# Niveshmitra

React fund discovery, investment planning and simulated portfolio for the Bharosa hackathon.

Complete the investor questionnaire, explore the five fictional funds, review a simulated purchase and open the resulting portfolio. Fund prices and performance in the bundled catalog are invented. Built as a team project at the Bharosa financial copilot hackathon.

## Run locally

Node 22.12+ and npm.

```sh
npm ci
npm run dev
```

The [sample catalog](public/data/funds.json) works locally. Live catalog refresh uses BHAROSA_SECRET_KEY in the server environment and the developer’s own access to Bharosa. Purchases in this prototype are simulated.

## Source layout

[src/](src/) contains the React application, questionnaire, cart and portfolio. [server/](server/) handles fund catalog retrieval, holdings and projection calculations. The [Vite middleware](vite.config.mjs) exposes these to the UI. [tests/](tests/) covers the journey and financial calculations.

## Verify

```sh
npm test
npm run build
```
