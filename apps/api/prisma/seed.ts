import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function seed() {
  const adminEmail = (process.env.ADMIN_EMAIL || "admin@krikbuzz.live").toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || "Admin@Krikbuzz2026!";
  const adminName = process.env.ADMIN_NAME || "Match Admin";
  const oversPerInnings = Math.max(1, Number(process.env.DEMO_OVERS_PER_INNINGS || 5));

  const passwordHash = await bcrypt.hash(adminPassword, 10);

  await prisma.user.upsert({
    where: { email: adminEmail },
    update: { role: "admin", name: adminName },
    create: {
      email: adminEmail,
      name: adminName,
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
      oversPerInnings,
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

  console.log(`Seeded admin (${adminEmail}) and match (id="demo", ${oversPerInnings} overs/innings).`);
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
