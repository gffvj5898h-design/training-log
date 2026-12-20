import Foundation
import UIKit
import WebKit
import HealthKit

@MainActor
final class HealthBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    weak var webView: WKWebView?
    private let store = HKHealthStore()
    private let defaults = UserDefaults.standard
    private let ownerKey = "healthkit.owner.v1"
    private var task: Task<Void, Never>?
    private var activeObserver: NSObjectProtocol?
    private let pulseUnit = HKUnit.count().unitDivided(by: .minute())
    private let iso = ISO8601DateFormatter()
    private let dayFormatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    private struct Metric {
        let key: String
        let identifier: HKQuantityTypeIdentifier
        let unit: HKUnit
        let cumulative: Bool
    }

    private var metrics: [Metric] {
        [
            Metric(key: "resting_hr", identifier: .restingHeartRate, unit: pulseUnit, cumulative: false),
            Metric(key: "hrv", identifier: .heartRateVariabilitySDNN, unit: .secondUnit(with: .milli), cumulative: false),
            Metric(key: "weight", identifier: .bodyMass, unit: .gramUnit(with: .kilo), cumulative: false),
            Metric(key: "vo2max", identifier: .vo2Max, unit: .literUnit(with: .milli).unitDivided(by: .gramUnit(with: .kilo)).unitDivided(by: .minute()), cumulative: false),
            Metric(key: "respiratory", identifier: .respiratoryRate, unit: pulseUnit, cumulative: false),
            Metric(key: "steps", identifier: .stepCount, unit: .count(), cumulative: true),
            Metric(key: "active_energy", identifier: .activeEnergyBurned, unit: .kilocalorie(), cumulative: true)
        ]
    }
    private var pulseType: HKQuantityType { HKQuantityType.quantityType(forIdentifier: .heartRate)! }
    private var sleepType: HKCategoryType { HKCategoryType.categoryType(forIdentifier: .sleepAnalysis)! }
    private var readTypes: Set<HKObjectType> {
        var types = Set<HKObjectType>([pulseType, sleepType, HKObjectType.workoutType()])
        if let distance = HKQuantityType.quantityType(forIdentifier: .distanceWalkingRunning) {
            types.insert(distance)
        }
        for metric in metrics {
            if let type = HKQuantityType.quantityType(forIdentifier: metric.identifier) { types.insert(type) }
        }
        return types
    }
    private func localPage(_ url: URL?) -> Bool {
        guard let url, url.isFileURL,
              let expected = Bundle.main.url(forResource: "index", withExtension: "html") else { return false }
        return url.standardizedFileURL.path == expected.standardizedFileURL.path
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = navigationAction.request.url
        if localPage(url) { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        if navigationAction.navigationType == .linkActivated, let url, url.scheme == "https" {
            UIApplication.shared.open(url)
        }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard localPage(webView.url) else { return }
        if activeObserver == nil {
            activeObserver = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in self?.requestRefresh() }
            }
        }
        requestRefresh()
    }
    func stop() {
        task?.cancel()
        if let activeObserver { NotificationCenter.default.removeObserver(activeObserver) }
        activeObserver = nil
    }
    private func requestRefresh() {
        guard let webView, localPage(webView.url) else { return }
        webView.evaluateJavaScript("window.trainingHealthAutoSync && window.trainingHealthAutoSync()", completionHandler: nil)
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "trainingHealth", message.frameInfo.isMainFrame,
              localPage(message.frameInfo.request.url), localPage(webView?.url),
              let body = message.body as? [String: Any],
              let scope = body["scope"] as? String, UUID(uuidString: scope) != nil,
              let action = body["action"] as? String,
              ["connect", "sync"].contains(action), task == nil else { return }
        task = Task { [weak self] in
            guard let self else { return }
            defer { self.task = nil }
            do {
                guard HKHealthStore.isHealthDataAvailable() else { throw BridgeError("HealthKit недоступен на этом устройстве.") }
                if let owner = self.defaults.string(forKey: self.ownerKey), owner != scope {
                    throw BridgeError("Apple Health уже привязан к другому профилю на этом iPhone.")
                }
                if action == "connect" {
                    try await self.authorize()
                    self.defaults.set(scope, forKey: self.ownerKey)
                } else if self.defaults.string(forKey: self.ownerKey) != scope {
                    throw BridgeError("Сначала подключите Apple Health в своём профиле.")
                }
                _ = try await self.send(["kind": "connected", "scope": scope])
                let count = try await self.syncPulse(scope: scope)
                let (rows, errors) = await self.dailyMetrics()
                var warnings = errors
                do {
                    let (runs, skipped) = try await self.recentRuns()
                    _ = try await self.send(["kind": "runs", "scope": scope, "rows": runs, "skipped": skipped])
                } catch { warnings.append("runs") }
                try Task.checkCancellation()
                _ = try await self.send(["kind": "metrics", "scope": scope, "rows": rows])
                _ = try await self.send(["kind": "done", "scope": scope, "count": count,
                    "metrics": rows.count, "warnings": warnings])
            } catch {
                _ = try? await self.send(["kind": "error", "scope": scope,
                    "message": error.localizedDescription])
            }
        }
    }
    private func send(_ payload: [String: Any]) async throws -> Any? {
        guard let webView, localPage(webView.url) else { throw BridgeError("Журнал недоступен.") }
        let result = try await webView.callAsyncJavaScript(
            "return await window.trainingHealthReceive(payload)",
            arguments: ["payload": payload], in: nil, contentWorld: .page)
        guard (result as? Bool) == true else { throw BridgeError("Журнал не подтвердил запись данных.") }
        return result
    }
    private func authorize() async throws {
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            store.requestAuthorization(toShare: [], read: readTypes) { success, error in
                if let error { c.resume(throwing: error) }
                else if !success { c.resume(throwing: BridgeError("Не удалось запросить разрешения.")) }
                else { c.resume() }
            }
        }
    }
    private func pulsePage(anchor: HKQueryAnchor?) async throws -> ([HKSample], Int, HKQueryAnchor) {
        try await withCheckedThrowingContinuation { c in
            let q = HKAnchoredObjectQuery(type: pulseType, predicate: nil, anchor: anchor, limit: 2000) { _, samples, deleted, next, error in
                if let error { c.resume(throwing: error); return }
                guard let next else { c.resume(throwing: BridgeError("HealthKit не вернул курсор.")); return }
                c.resume(returning: (samples ?? [], deleted?.count ?? 0, next))
            }
            store.execute(q)
        }
    }
    private func syncPulse(scope: String) async throws -> Int {
        let key = "healthkit.pulse.anchor.v1." + scope
        var anchor: HKQueryAnchor?
        if let data = defaults.data(forKey: key) {
            anchor = try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
        }
        var count = 0
        while true {
            try Task.checkCancellation()
            let (samples, deleted, next) = try await pulsePage(anchor: anchor)
            let rows: [[Double]] = samples.compactMap { sample in
                guard let s = sample as? HKQuantitySample else { return nil }
                let value = s.quantity.doubleValue(for: pulseUnit)
                guard value.isFinite, value > 0, value <= 350 else { return nil }
                return [s.startDate.timeIntervalSince1970 * 1000, value]
            }
            if !rows.isEmpty {
                _ = try await send(["kind": "pulse", "scope": scope, "rows": rows])
                count += rows.count
            }
            defaults.set(try NSKeyedArchiver.archivedData(withRootObject: next, requiringSecureCoding: true), forKey: key)
            anchor = next
            if samples.isEmpty && deleted == 0 { break }
        }
        return count
    }
    private func samples(type: HKSampleType, from: Date, to: Date) async throws -> [HKSample] {
        let predicate = HKQuery.predicateForSamples(withStart: from, end: to, options: [])
        return try await withCheckedThrowingContinuation { c in
            let query = HKSampleQuery(sampleType: type, predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, rows, error in
                if let error { c.resume(throwing: error) } else { c.resume(returning: rows ?? []) }
            }
            store.execute(query)
        }
    }
    private func sums(type: HKQuantityType, unit: HKUnit, from: Date, to: Date) async throws -> [(Date, Double)] {
        let predicate = HKQuery.predicateForSamples(withStart: from, end: to, options: [])
        return try await withCheckedThrowingContinuation { c in
            let query = HKStatisticsCollectionQuery(quantityType: type, quantitySamplePredicate: predicate,
                options: .cumulativeSum, anchorDate: from, intervalComponents: DateComponents(day: 1))
            query.initialResultsHandler = { _, collection, error in
                if let error { c.resume(throwing: error); return }
                var rows: [(Date, Double)] = []
                collection?.enumerateStatistics(from: from, to: to) { stat, _ in
                    if let sum = stat.sumQuantity() { rows.append((stat.startDate, sum.doubleValue(for: unit))) }
                }
                c.resume(returning: rows)
            }
            store.execute(query)
        }
    }
    // Hand the journal read-only candidates. Adding them to history requires selection.
    private func recentRuns() async throws -> ([[String: Any]], Int) {
        let now = Date()
        let cal = Calendar.current
        guard let start = cal.date(byAdding: .day, value: -89, to: cal.startOfDay(for: now)),
              let distance = HKQuantityType.quantityType(forIdentifier: .distanceWalkingRunning)
        else { return ([], 0) }
        let raw = try await samples(type: HKObjectType.workoutType(), from: start, to: now)
        var rows: [[String: Any]] = []
        var skipped = 0
        for case let workout as HKWorkout in raw where workout.workoutActivityType == .running {
            guard workout.startDate >= start, workout.endDate <= now else { continue }
            let quantity = workout.statistics(for: distance)?.sumQuantity() ?? workout.totalDistance
            guard let km = quantity?.doubleValue(for: HKUnit.meterUnit(with: .kilo)),
                  km.isFinite, km > 0, workout.duration.isFinite, workout.duration > 0 else {
                skipped += 1
                continue
            }
            rows.append(["start": Int64(workout.startDate.timeIntervalSince1970 * 1000),
                         "date": dayFormatter.string(from: workout.startDate),
                         "seconds": workout.duration, "km": km])
        }
        return (rows, skipped)
    }

    private func dailyMetrics() async -> ([[String: Any]], [String]) {
        let cal = Calendar.current
        let now = Date()
        let start = cal.date(byAdding: .day, value: -89, to: cal.startOfDay(for: now))!
        var rows: [[String: Any]] = []
        var errors: [String] = []
        func row(_ type: String, _ date: Date, _ value: Double) -> [String: Any] {
            ["type": type, "date": dayFormatter.string(from: date), "value": value]
        }
        for metric in metrics {
            guard !Task.isCancelled else { break }
            guard let type = HKQuantityType.quantityType(forIdentifier: metric.identifier) else { continue }
            do {
                if metric.cumulative {
                    let stats = try await sums(type: type, unit: metric.unit, from: start, to: now)
                    for (date, value) in stats where value.isFinite && value >= 0 { rows.append(row(metric.key, date, value)) }
                } else {
                    let data = try await samples(type: type, from: start, to: now)
                    var latest: [String: HKQuantitySample] = [:]
                    for s in data.compactMap({ $0 as? HKQuantitySample }) {
                        let key = dayFormatter.string(from: s.startDate)
                        if latest[key] == nil || latest[key]!.startDate < s.startDate { latest[key] = s }
                    }
                    for s in latest.values {
                        let value = s.quantity.doubleValue(for: metric.unit)
                        if value.isFinite && value >= 0 { rows.append(row(metric.key, s.startDate, value)) }
                    }
                }
            } catch { errors.append(metric.key) }
        }
        do {
            let raw = try await samples(type: sleepType, from: start, to: now)
            // Exclude in-bed and awake; merge overlapping asleep intervals across sources.
            let asleep = Set([HKCategoryValueSleepAnalysis.asleepUnspecified.rawValue,
                              HKCategoryValueSleepAnalysis.asleepCore.rawValue,
                              HKCategoryValueSleepAnalysis.asleepDeep.rawValue,
                              HKCategoryValueSleepAnalysis.asleepREM.rawValue])
            let intervals = raw.compactMap { $0 as? HKCategorySample }.filter { asleep.contains($0.value) }
                .map { (max($0.startDate, start), min($0.endDate, now)) }.filter { $0.0 < $0.1 }.sorted { $0.0 < $1.0 }
            var merged: [(Date, Date)] = []
            for (a,b) in intervals {
                if let last = merged.last, a <= last.1 { merged[merged.count - 1] = (last.0, max(last.1,b)) }
                else { merged.append((a,b)) }
            }
            var totals: [Date: Double] = [:]
            for (a,b) in merged {
                var cursor = a
                while cursor < b {
                    let day = cal.startOfDay(for: cursor)
                    guard let next = cal.date(byAdding: .day, value: 1, to: day), next > cursor else { break }
                    let end = min(next,b)
                    totals[day, default: 0] += end.timeIntervalSince(cursor) / 3600
                    cursor = end
                }
            }
            for (day,value) in totals { rows.append(row("sleep_hours", day, value)) }
        } catch { errors.append("sleep_hours") }
        return (rows, errors)
    }
}
private struct BridgeError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

extension HealthBridge: WKUIDelegate {
    // Limit system prompts to the bundled journal, like the HealthKit bridge.
    private func dialogHost(_ view: WKWebView, frame: WKFrameInfo) -> UIViewController? {
        guard view === webView, frame.isMainFrame, localPage(view.url),
              let host = view.window?.rootViewController,
              host.presentedViewController == nil, !host.isBeingDismissed else { return nil }
        return host
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard let host = dialogHost(webView, frame: frame) else {
            completionHandler(false)
            return
        }
        let dialog = UIAlertController(title: "Тренировки", message: message, preferredStyle: .alert)
        dialog.addAction(UIAlertAction(title: "Отмена", style: .cancel) { _ in completionHandler(false) })
        dialog.addAction(UIAlertAction(title: "Подтвердить", style: .default) { _ in completionHandler(true) })
        host.present(dialog, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard let host = dialogHost(webView, frame: frame) else {
            completionHandler()
            return
        }
        let dialog = UIAlertController(title: "Тренировки", message: message, preferredStyle: .alert)
        dialog.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        host.present(dialog, animated: true)
    }
}
