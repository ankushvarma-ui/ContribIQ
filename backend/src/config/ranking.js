// Ranking weights. Scores are relative orderings, NOT probabilities of success.
// Each factor is normalised to 0..1, multiplied by its weight, then summed.
export default {
  weights: {
    technical: 0.30,
    clarity: 0.15,
    contributingDocs: 0.08,
    availability: 0.17,
    reproduction: 0.10,
    repoActivity: 0.10,
    tests: 0.05,
    lowInterest: 0.05, // fewer other ContribIQ users viewing/bookmarking => higher
  },
  availabilityValue: { potentially_available: 1, unknown: 0.5, possible_competition: 0.25, likely_occupied: 0 },
  congestion: { windowDays: 7, penaltyPerViewer: 0.03, maxPenalty: 0.25 },
  diversity: { maxPerRepository: 2 },
  issueMaxAgeDays: 730,
  candidatePoolSize: 300,
  defaultLimit: 20,
};
