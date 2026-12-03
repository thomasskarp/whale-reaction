import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { mapAnchorError, type PmAmmClient, type SwapDirection } from "@pm-amm/sdk";

export interface TradeReceipt {
  signature: string;
  marketAddress: string;
  marketLabel: string;
  direction: SwapDirection;
  amountLabel: string;
  timestamp: number;
}

/**
 * Extract readable error message from Anchor/Solana failures.
 * If Anchor throws "Unknown action 'undefined'", simulates the swap ix
 * to expose raw program logs (as documented in PREDICT gotchas).
 */
export async function formatSolanaTxError(
  err: unknown,
  simContext?: {
    connection: Connection;
    client: PmAmmClient;
    owner: PublicKey;
    market: PublicKey;
    direction: SwapDirection;
    amountInMicro: number;
    minOutMicro: number;
  },
): Promise<string> {
  const mapped = mapAnchorError(err);
  if (mapped) {
    return `${mapped.name} (${mapped.code}): ${mapped.msg}`;
  }

  const rawMsg = err instanceof Error ? err.message : String(err);

  if (
    rawMsg.includes("Attempt to debit an account") ||
    rawMsg.includes("no record of a prior credit")
  ) {
    return "Burner wallet has 0 devnet SOL for transaction fees. Fund ~0.01 SOL at faucet.solana.com first.";
  }

  if (rawMsg.includes("Unknown action") && simContext) {
    try {
      const { connection, client, owner, market, direction, amountInMicro, minOutMicro } =
        simContext;
      const yesMint = client.yesMint(market);
      const noMint = client.noMint(market);
      const yesAta = getAssociatedTokenAddressSync(yesMint, owner);
      const noAta = getAssociatedTokenAddressSync(noMint, owner);
      const tx = new Transaction().add(
        createAssociatedTokenAccountIdempotentInstruction(owner, yesAta, owner, yesMint),
        createAssociatedTokenAccountIdempotentInstruction(owner, noAta, owner, noMint),
        await client.ix.swap({
          signer: owner,
          market,
          direction,
          amountIn: amountInMicro,
          minOutput: minOutMicro,
        }),
      );
      tx.feePayer = owner;
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      tx.recentBlockhash = blockhash;
      const sim = await connection.simulateTransaction(tx);
      const errLog = sim.value.logs?.find(
        (l) => l.includes("Error") || l.includes("failed") || l.includes("insufficient"),
      );
      if (errLog) return errLog;
      if (sim.value.err) return `Simulation failed: ${JSON.stringify(sim.value.err)}`;
    } catch {
      // fall back to rawMsg below
    }
  }

  return rawMsg.length > 180 ? `${rawMsg.slice(0, 180)}…` : rawMsg;
}
