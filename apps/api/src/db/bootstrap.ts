import bcrypt from "bcryptjs";
import { config } from "../config/env.js";
import { prisma } from "./prisma.js";

/**
 * Auto-seeds the default admin user and the always-live `demo` match on startup
 * so the application works out of the box with zero manual steps.
 */
export async function ensureSeedData(): Promise<void> {
  const passwordHash = await bcrypt.hash(config.adminPassword, 10);

  await prisma.user.upsert({
    where: { email: config.adminEmail },
    update: { role: "admin", name: config.adminName },
    create: {
      email: config.adminEmail,
      name: config.adminName,
      passwordHash,
      role: "admin",
    },
  });

  await prisma.match.upsert({
    where: { id: "demo" },
    update: {},
    create: {
      id: "demo",
      title: "Krikbuzz Premier Clash · Live Demo",
      teamA: "Mumbai Mavericks",
      teamB: "Bengaluru Blazers",
      teamAShort: "MUM",
      teamBShort: "BLR",
      oversPerInnings: config.demoOversPerInnings,
      status: "live",
      currentInnings: 1,
      cycleNumber: 1,
      lastSeq: 0,
      tossInfo: "Mumbai Mavericks won the toss and elected to bat",
      battingTeam: "Mumbai Mavericks",
      bowlingTeam: "Bengaluru Blazers",
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      statusText: "1st Innings · Match starting live",
      striker: "R. Sharma",
      nonStriker: "S. Yadav",
      bowler: "J. Hazlewood",
      inningsSummaries: [],
    },
  });
}
