# Niveshmitra

React fund discovery, investment planning and simulated portfolio for the Bharosa hackathon.

![Eligible fictional funds after confirming a demo investor persona](docs/discover.png)

## Walk through a simulated purchase

Choose **Try an example**, build a persona, select an approach and confirm. Choose a demo fund, add an amount to the cart, review the purchase and open the portfolio. The sample catalog uses a simulated valuation date.

<details><summary>See the portfolio after purchase confirmation</summary>

![Simulated holdings after buying a fictional fund in the demo](docs/simulated-portfolio.png)

</details>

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

### Browser regression

After the production build, run `npx playwright install chromium` and `npm run test:e2e`. Playwright launches a loopback server and exercises the workflow described above in a fresh browser profile.
