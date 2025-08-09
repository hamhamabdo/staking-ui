import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import { WagmiProvider, createConfig, http } from "wagmi";
import { base, baseSepolia } from "wagmi/chains";
import { RainbowKitProvider, darkTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { injected } from "wagmi/connectors";           // ⬅️ injected = MetaMask/Brave/etc
import { walletConnect } from "wagmi/connectors";      // optional fallback
import "@rainbow-me/rainbowkit/styles.css";

const projectId = "d45aa00bdd1c0368c0bf1daa524d0d3d"; // your WC id

const config = createConfig({
  chains: [baseSepolia, base],
  transports: {
    [baseSepolia.id]: http("https://sepolia.base.org"),
    [base.id]: http("https://mainnet.base.org"),
  },
  connectors: [
    injected({ // ✅ use the browser extension first
      shimDisconnect: true,
    }),
    walletConnect({ projectId }), // optional fallback (QR / mobile)
  ],
  multiInjectedProviderDiscovery: true,
});

const queryClient = new QueryClient();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider theme={darkTheme()}>
          <App />
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </React.StrictMode>
);
