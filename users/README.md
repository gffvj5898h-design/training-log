# User vaults

Each user is assigned an opaque UUID. When GitHub write access is configured, the application creates `users/<UUID>/vault.json` in the `main` branch using the GitHub Contents API.

Only an AES-256-GCM encrypted envelope is stored here. The password is not stored. Client-side key derivation: PBKDF2-HMAC-SHA-256 (600,000 iterations), followed by HKDF for domain-separated encryption and pulse-row ID keys. Use a unique long passphrase. A public repository exposes ciphertext, folder identifiers and commit metadata; it is not a private database or a server-side authentication provider.

An authorized owner must supply a fine-grained GitHub token limited to this repository with Contents read/write permission in the application, not in chat or source code. The token exists only in the current page's memory, is cleared on logout/reload, and must never be shared with other users. Profile creation and writes require that permission. An encrypted profile can be unlocked on another device using its ID and passphrase. Without a token, local profiles function normally and no remote folder is created. Automatic upload is enabled only during the authorized session; SHA checks prevent blind overwrites. Cloud vaults are limited to 800 KB encoded JSON; larger datasets remain local and can be exported.

Do not commit passwords, tokens, plain JSON backups, training data or health data into these folders. Existing legacy data is never automatically assigned to another profile. Server-side account authorization and role-restricted writes would require a separately configured backend with server-held credentials.
