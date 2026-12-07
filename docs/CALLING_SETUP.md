# In-app calling setup

TES voice and video calls use private Daily rooms. The call-session Edge Function creates a room, creates short-lived participant tokens, and records the call session. It does not record audio or video.

Before enabling in-app calls, add these values as **Supabase Edge Function secrets** for the production project:

- `DAILY_API_KEY` — Daily REST API key for the room-owning account
- `DAILY_DOMAIN` — Daily subdomain, for example `your-team` (not a room URL)
- `DAILY_BASE_URL` — optional; defaults to `https://api.daily.co/v1`

Do not put these values in Vite/client environment variables, source files, GitHub commits, or chat messages.

After saving the secrets, deploy the updated `call-session` Edge Function and reopen an order/deal conversation. The authenticated provider-status action probes Daily's domain configuration endpoint, verifies that the API key is accepted and the returned domain matches `DAILY_DOMAIN`, and returns only a readiness boolean. It never returns a secret. Voice/video buttons remain disabled until that check succeeds.

A real end-to-end test requires two separate signed-in participant accounts, microphone/camera permissions, and a call between different networks. A single-account test cannot verify participant relay or incoming-call delivery.

WhatsApp and Telegram links open external apps; TES cannot observe those calls. Use the call log to record their outcome.
