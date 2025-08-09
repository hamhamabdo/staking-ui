// src/App.jsx
import React, { useEffect, useMemo, useState } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  useAccount,
  useChainId,
  usePublicClient,
  useReadContract,
  useWriteContract,
  useWaitForTransactionReceipt,
} from "wagmi";
import axios from "axios";
import { formatUnits } from "viem";

import { STAKING_ABI } from "./abi";
import { ERC20_ABI } from "./abi-erc20";
import { ERC721_MIN_ABI } from "./abi-erc721-min";

/* --------------------------------------------------------
   CONFIG — change to your addresses
-------------------------------------------------------- */
const NFT_ADDRESS = "0x4286fC9a31D9281aE6241F8a60A188738066bb5a";

const STAKING = {
  84532: "0x61ab02974d134adfE75648962b14344a02FAD2c8", // Base Sepolia
  8453:  "0x61ab02974d134adfE75648962b14344a02FAD2c8", // Base mainnet
};

const POINTS = {
  84532: "0x3359183a523a76d691B15fb228d5fb17B6141f88",
  8453:  "0x3359183a523a76d691B15fb228d5fb17B6141f88",
};

// Alchemy NFT API v3 endpoints (project key embedded in path)
const ALCHEMY = {
  84532: "https://base-sepolia.g.alchemy.com/nft/v3/sJ_ICKnfU_0mBGt7zod0YlDx3mkBsuLW",
  8453:  "https://base-mainnet.g.alchemy.com/nft/v3/sJ_ICKnfU_0mBGt7zod0YlDx3mkBsuLW",
};
/* ------------------------------------------------------ */

function parseTokenIdToBigInt(tid) {
  if (typeof tid === "string") return BigInt(tid);
  if (typeof tid === "number") return BigInt(tid);
  return BigInt(String(tid));
}

export default function App() {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const publicClient = usePublicClient();

  const staking = STAKING[chainId];
  const pointsToken = POINTS[chainId];

  const [walletNfts, setWalletNfts] = useState([]);
  const [stakedNfts, setStakedNfts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);

  // selections
  const selectedWalletIds = useMemo(
    () => walletNfts.filter(n => n.selected).map(n => n.id),
    [walletNfts]
  );
  const selectedStakedIds = useMemo(
    () => stakedNfts.filter(n => n.selected).map(n => n.id),
    [stakedNfts]
  );

  const { writeContractAsync, data: txHash } = useWriteContract();
  const { isLoading: isPending } = useWaitForTransactionReceipt({ hash: txHash });

  /* --------------------------------------------------------
     1) Load wallet NFTs (left) from Alchemy
  -------------------------------------------------------- */
  useEffect(() => {
    if (!address || !ALCHEMY[chainId]) return;

    (async () => {
      setLoading(true);
      try {
        // Build the Alchemy URL safely
        const base = `${ALCHEMY[chainId]}/getNFTsForOwner`;
        const params = new URLSearchParams({
          owner: address,
          'contractAddresses[]': NFT_ADDRESS,
          withMetadata: 'true',
          pageSize: '100',
        });
        const url = `${base}?${params.toString()}`;

        const { data } = await axios.get(url);

        const owned = (data?.ownedNfts || []).map((n) => {
          const idBig = parseTokenIdToBigInt(n.tokenId);
          return {
            id: idBig,
            label: idBig.toString(),
            img: n.image?.cachedUrl || n.media?.[0]?.gateway || "",
            selected: false,
          };
        });

        setWalletNfts(owned);
      } catch (e) {
        console.error("[Alchemy getNFTsForOwner] failed:", e);
        setWalletNfts([]);
      } finally {
        setLoading(false);
      }
    })();
  }, [address, chainId, refresh]);

  /* --------------------------------------------------------
     2) Hydrate staked NFTs (right) from staking contract
  -------------------------------------------------------- */
  useEffect(() => {
    if (!address || !staking || !publicClient) return;

    (async () => {
      try {
        const ids = await publicClient.readContract({
          address: staking,
          abi: STAKING_ABI,
          functionName: "stakedTokensOf",
          args: [address],
        });

        const items = await Promise.all(
          ids.map(async (id) => {
            let img = "";
            try {
              const uri = await publicClient.readContract({
                address: NFT_ADDRESS,
                abi: ERC721_MIN_ABI,
                functionName: "tokenURI",
                args: [id],
              });
              const http = uri?.replace(/^ipfs:\/\//, "https://ipfs.io/ipfs/");
              if (http) {
                const res = await axios.get(http);
                img = (res?.data?.image || "").replace(/^ipfs:\/\//, "https://ipfs.io/ipfs/");
              }
            } catch (_) {}
            return { id, label: id.toString(), img, selected: false };
          })
        );

        setStakedNfts(items);
      } catch (err) {
        console.warn("[stakedTokensOf] read failed:", err);
        setStakedNfts([]);
      }
    })();
  }, [address, chainId, staking, publicClient, refresh]);

  /* --------------------------------------------------------
     3) Points: claimed (ERC20) + accrued (live)
  -------------------------------------------------------- */
  const { data: decimals } = useReadContract({
    address: pointsToken,
    abi: ERC20_ABI,
    functionName: "decimals",
    query: { enabled: !!pointsToken },
  });
  const tokenDecimals = decimals ? Number(decimals) : 18;

  const { data: symbol } = useReadContract({
    address: pointsToken,
    abi: ERC20_ABI,
    functionName: "symbol",
    query: { enabled: !!pointsToken },
  });

  const {
    data: rawBal,
    refetch: refetchBal,
  } = useReadContract({
    address: pointsToken,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: isConnected ? [address] : undefined,
    query: { enabled: !!pointsToken && isConnected },
  });

  const pointsBalance = rawBal ? formatUnits(rawBal, tokenDecimals) : "0";

  const { data: ratePerSecond } = useReadContract({
    address: staking,
    abi: STAKING_ABI,
    functionName: "RATE_PER_SECOND",
    query: { enabled: !!staking },
  });

  const { data: stakesData } = useReadContract({
    address: staking,
    abi: STAKING_ABI,
    functionName: "stakesOf",
    args: isConnected ? [address] : undefined,
    query: { enabled: !!staking && isConnected },
  });

  const [accruedLive, setAccruedLive] = useState("—");
  useEffect(() => {
    if (!stakesData || !ratePerSecond) {
      setAccruedLive("—");
      return;
    }
    const [ids, since] = stakesData;
    if (!ids?.length) {
      setAccruedLive("0");
      return;
    }

    const rate = BigInt(ratePerSecond);

    function recompute() {
      const now = BigInt(Math.floor(Date.now() / 1000));
      let total = 0n;
      for (let i = 0; i < ids.length; i++) {
        const started = BigInt(since[i]);
        const elapsed = now > started ? now - started : 0n;
        total += elapsed * rate;
      }
      setAccruedLive(formatUnits(total, tokenDecimals));
    }

    recompute();
    const t = setInterval(recompute, 1000);
    return () => clearInterval(t);
  }, [stakesData, ratePerSecond, tokenDecimals]);

  /* --------------------------------------------------------
     UI helpers
  -------------------------------------------------------- */
  function toggle(list, setList, id) {
    setList(list.map(n => (n.id === id ? { ...n, selected: !n.selected } : n)));
  }
  function selectAll(list, setList, v) {
    setList(list.map(n => ({ ...n, selected: v })));
  }

  /* --------------------------------------------------------
     Actions (all with refetchBal at end)
  -------------------------------------------------------- */
  async function approveAll() {
    if (!staking) return;
    const NFT_ABI = [
      {
        inputs: [
          { internalType: "address", name: "operator", type: "address" },
          { internalType: "bool",    name: "approved", type: "bool" },
        ],
        name: "setApprovalForAll",
        outputs: [],
        stateMutability: "nonpayable",
        type: "function",
      },
    ];
    await writeContractAsync({
      address: NFT_ADDRESS,
      abi: NFT_ABI,
      functionName: "setApprovalForAll",
      args: [staking, true],
    });
  }

  async function doStake() {
    if (!staking || !selectedWalletIds.length) return;
    await writeContractAsync({
      address: staking,
      abi: STAKING_ABI,
      functionName: "stake",
      args: [selectedWalletIds],
    });
    const moved = walletNfts.filter(n => n.selected).map(n => ({ ...n, selected: false }));
    setWalletNfts(walletNfts.filter(n => !n.selected));
    setStakedNfts([...moved, ...stakedNfts]);
    setRefresh(r => r + 1);
    await refetchBal();
  }

  async function doUnstake() {
    if (!staking || !selectedStakedIds.length) return;
    await writeContractAsync({
      address: staking,
      abi: STAKING_ABI,
      functionName: "unstake",
      args: [selectedStakedIds],
    });
    const moved = stakedNfts.filter(n => n.selected).map(n => ({ ...n, selected: false }));
    setStakedNfts(stakedNfts.filter(n => !n.selected));
    setWalletNfts([...moved, ...walletNfts]);
    setRefresh(r => r + 1);
    await refetchBal();
  }

  async function doClaim() {
    if (!staking || !selectedStakedIds.length) return;
    await writeContractAsync({
      address: staking,
      abi: STAKING_ABI,
      functionName: "claim",
      args: [selectedStakedIds],
    });
    setRefresh(r => r + 1);
    await refetchBal();
  }

  async function claimAll() {
    if (!staking || !stakedNfts.length) return;
    const ids = stakedNfts.map(n => n.id);
    await writeContractAsync({
      address: staking,
      abi: STAKING_ABI,
      functionName: "claim",
      args: [ids],
    });
    setRefresh(r => r + 1);
    await refetchBal();
  }

  async function unstakeAll() {
    if (!staking || !stakedNfts.length) return;
    const ids = stakedNfts.map(n => n.id);
    await writeContractAsync({
      address: staking,
      abi: STAKING_ABI,
      functionName: "unstake",
      args: [ids],
    });
    const moved = stakedNfts.map(n => ({ ...n, selected: false }));
    setStakedNfts([]);
    setWalletNfts([...moved, ...walletNfts]);
    setRefresh(r => r + 1);
    await refetchBal();
  }

  /* --------------------------------------------------------
     Render
  -------------------------------------------------------- */
  return (
    <div className="min-h-screen bg-slate-900 text-white">
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Coony Staking</h1>
          <ConnectButton />
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="px-4 py-3 rounded-xl bg-white/5 border border-white/10">
            <div className="text-xs opacity-70">Accrued (unclaimed)</div>
            <div className="text-lg font-bold tabular-nums">
              {accruedLive} {symbol ?? ""}
            </div>
          </div>

          <div className="px-4 py-3 rounded-xl bg-white/5 border border-white/10">
            <div className="text-xs opacity-70">Balance (claimed)</div>
            <div className="text-lg font-bold tabular-nums">
              {pointsBalance} {symbol ?? ""}
            </div>
          </div>
        </div>

        <main className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Wallet */}
          <section className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold">Your Wallet ({walletNfts.length})</h2>
              <div className="flex gap-2">
                <button className="btn" onClick={() => selectAll(walletNfts, setWalletNfts, true)}>Select All</button>
                <button className="btn" onClick={() => selectAll(walletNfts, setWalletNfts, false)}>Clear</button>
              </div>
            </div>

            <div className="flex gap-2 mb-4">
              <button className="btn" onClick={approveAll}>Approve All</button>
              <button
                className="btn btn-primary disabled:opacity-50"
                disabled={!selectedWalletIds.length || isPending}
                onClick={doStake}
              >
                {isPending ? "Pending…" : `Stake Selected (${selectedWalletIds.length})`}
              </button>
            </div>

            <Grid
              items={walletNfts}
              emptyText={loading ? "Loading…" : "No NFTs found"}
              onToggle={id => toggle(walletNfts, setWalletNfts, id)}
            />
          </section>

          {/* Staked */}
          <section className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold">Staked ({stakedNfts.length})</h2>
              <div className="flex gap-2">
                <button className="btn" onClick={() => selectAll(stakedNfts, setStakedNfts, true)}>Select All</button>
                <button className="btn" onClick={() => selectAll(stakedNfts, setStakedNfts, false)}>Clear</button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mb-4">
              <button className="btn" onClick={doClaim} disabled={!selectedStakedIds.length || isPending}>Claim Selected</button>
              <button className="btn" onClick={claimAll} disabled={!stakedNfts.length || isPending}>Claim All</button>
              <button
                className="btn btn-primary disabled:opacity-50"
                disabled={!selectedStakedIds.length || isPending}
                onClick={doUnstake}
              >
                {isPending ? "Pending…" : `Unstake Selected (${selectedStakedIds.length})`}
              </button>
              <button className="btn btn-primary" onClick={unstakeAll} disabled={!stakedNfts.length || isPending}>Unstake All</button>
            </div>

            <Grid
              items={stakedNfts}
              emptyText="You have no NFTs currently staked."
              onToggle={id => toggle(stakedNfts, setStakedNfts, id)}
            />
          </section>
        </main>
      </div>
    </div>
  );
}

/* ---------------------------- Grid ---------------------------- */
function Grid({ items, onToggle, emptyText }) {
  if (!items.length) return <div className="text-white/70 text-center py-16">{emptyText}</div>;

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
      {items.map((n) => (
        <div
          key={n.label}
          className={`card cursor-pointer ${n.selected ? "ring-2 ring-indigo-400" : ""}`}
          onClick={() => onToggle(n.id)}
        >
          {n.img ? (
            <img
              src={n.img}
              alt={`#${n.label}`}
              className="w-full aspect-square rounded-xl object-cover mb-3"
              loading="lazy"
            />
          ) : (
            <div className="w-full aspect-square rounded-xl bg-white/10 mb-3 flex items-center justify-center">
              #{n.label}
            </div>
          )}
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm text-white/80">Coony #{n.label}</div>
              <div className="badge mt-1">Select</div>
            </div>
            <input type="checkbox" readOnly checked={n.selected} />
          </div>
        </div>
      ))}
    </div>
  );
}
