import type { BallEventDTO, MatchDTO } from "@krikbuzz/shared";
import type { ScorecardData } from "./api";

const DB_NAME = "krikbuzz-offline-db";
const DB_VERSION = 1;
const STORE_NAME = "match_snapshots";

export interface OfflineMatchCache {
  matchId: string;
  match: MatchDTO;
  scorecard: ScorecardData | null;
  balls: BallEventDTO[];
  lastSeq: number;
  cachedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "matchId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineMatch(cache: OfflineMatchCache): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put({
        ...cache,
        balls: cache.balls.slice(-120), // keep latest 120 deliveries compact
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // non-fatal offline cache error
  }
}

export async function loadOfflineMatch(matchId: string): Promise<OfflineMatchCache | null> {
  try {
    const db = await openDb();
    const result = await new Promise<OfflineMatchCache | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(matchId);
      req.onsuccess = () => resolve((req.result as OfflineMatchCache) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    // Reject corrupted or incompatible cached snapshots (e.g. missing numeric runRate)
    if (
      !result ||
      !result.match ||
      typeof result.match.runRate !== "number" ||
      typeof result.match.runs !== "number"
    ) {
      return null;
    }
    return result;
  } catch {
    return null;
  }
}
