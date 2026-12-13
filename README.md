# BusGuru

Voice-first Bengaluru BMTC bus route assistant styled as a live ongoing phone call. Supports natural speech and code-mixed queries in **Kannada**, **Hindi**, **English**, **Kanglish**, and **Hinglish**, paired with live bus routes, nearby boarding stops, and ticket vs. pass comparisons.

## Key Features

- **Ongoing Call Experience:** Tap to call, talk naturally via Gemini Live API (`@google/genai`), mute/unmute, toggle speaker, or type destinations anytime.
- **Live BMTC Transit Lookups:** Combines Google Maps Places API (New), Routes API (`TRANSIT`), and Geocoding with BMTC live bus enrichment and Bengaluru hub fast-matching.
- **Saved History:** Automatically saves recent call route cards and frequent destinations locally in the browser for quick 1-tap rechecks.

## Running Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and add your keys:
   ```bash
   cp .env.example .env
   ```
   - `GEMINI_API_KEY`: Required for live voice sessions.
   - `VITE_GOOGLE_MAPS_API_KEY`: Required on the backend for Google Maps Routes API, Places API (New), and Geocoding API (ensure billing and those APIs are enabled without HTTP-referrer restrictions).
3. Start the development server on port `3000`:
   ```bash
   npm run dev
   ```

## Production Build

```bash
npm run build
NODE_ENV=production npm start
```

## Publishing to a New Public GitHub Repository

This workspace is already initialized with a clean, secret-free Git commit (`main` branch). To publish it to a new public repository on GitHub:

1. Create a new empty **Public** repository on GitHub (do not initialize it with a README or `.gitignore`).
2. Add your remote and push:
   ```bash
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```

## Public Prototype Link

- Publish directly to Cloud Run using the **Publish** button in Google AI Studio so visitors get full voice call and live route support with API keys kept safely on the server.
