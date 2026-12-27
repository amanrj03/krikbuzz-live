export interface TeamLineup {
  batters: string[]; // Full Playing XI in batting order
  bowlers: string[]; // Primary bowling unit
}

/**
 * Single source of truth for team Playing XI rosters across simulator, API scorecard, and UI.
 */
export const TEAM_LINEUPS: Record<string, TeamLineup> = {
  "Mumbai Mavericks": {
    batters: [
      "R. Sharma",
      "S. Yadav",
      "I. Kishan",
      "T. Varma",
      "H. Pandya",
      "T. David",
      "N. Dhir",
      "M. Santner",
      "D. Chahar",
      "J. Bumrah",
      "T. Boult",
    ],
    bowlers: ["J. Bumrah", "T. Boult", "H. Pandya", "M. Santner", "D. Chahar"],
  },
  "Bengaluru Blazers": {
    batters: [
      "V. Kohli",
      "P. Salt",
      "R. Patidar",
      "L. Livingstone",
      "J. Sharma",
      "R. Shepherd",
      "K. Pandya",
      "B. Kumar",
      "J. Hazlewood",
      "Y. Dayal",
      "S. Sharma",
    ],
    bowlers: ["J. Hazlewood", "B. Kumar", "K. Pandya", "Y. Dayal", "L. Livingstone"],
  },
};

export function getTeamLineup(team: string): TeamLineup {
  return (
    TEAM_LINEUPS[team] ?? {
      batters: [
        "A. Opener",
        "B. Toporder",
        "C. Anchor",
        "D. Striker",
        "E. Finisher",
        "F. Keeper",
        "G. Allrounder",
        "H. Spinner",
        "I. Pacer",
        "J. Bowler",
        "K. Tail",
      ],
      bowlers: ["I. Pacer", "J. Bowler", "H. Spinner", "G. Allrounder", "K. Tail"],
    }
  );
}
