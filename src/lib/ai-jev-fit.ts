import type { TaskFitScore } from "./ai-chat-judge";

export type ScoreProbabilities = readonly [number, number, number];
export type JevScoreProfile = { temperature: number; offsets: ScoreProbabilities };
type LabeledScore = { probabilities: ScoreProbabilities; expected: TaskFitScore };

export const jevFitVersion = "ordinal-calibration-v1";
const levels = [1, 2, 3] as const;
const temperatures = [0.65, 0.8, 1, 1.25, 1.5, 2] as const;
const offsets = [-1, -0.5, 0, 0.5, 1] as const;

export function calibrateJevScore(probabilities: ScoreProbabilities, profile: JevScoreProfile): ScoreProbabilities {
  if (profile.temperature === 1 && profile.offsets.every((offset) => offset === 0)) return probabilities;
  const logit = (index: number) => Math.log(Math.max(probabilities[index], 0.0001)) / profile.temperature + profile.offsets[index];
  const a = Math.exp(logit(0)), b = Math.exp(logit(1)), c = Math.exp(logit(2));
  const total = a + b + c;
  return [a / total, b / total, c / total];
}

export function mostLikelyJevScore(probabilities: ScoreProbabilities): TaskFitScore {
  const best = Math.max(...probabilities);
  return probabilities[2] === best ? 3 : probabilities[1] === best ? 2 : 1;
}

export function confidentJevScore(probabilities: ScoreProbabilities) {
  const score = mostLikelyJevScore(probabilities);
  return probabilities[score - 1] >= 0.7 ? score : null;
}

export function fitJevScores(rows: readonly LabeledScore[]): JevScoreProfile | null {
  const byScore = levels.map((level) => rows.filter(({ expected }) => expected === level));
  if (rows.length < 24 || byScore.some((matches) => matches.length < 4)) return null;

  function loss(profile: JevScoreProfile) {
    const error = byScore.reduce((sum, matches) => sum + matches.reduce((classLoss, { probabilities, expected }) =>
      classLoss - Math.log(Math.max(calibrateJevScore(probabilities, profile)[expected - 1], 0.0001)), 0) / matches.length, 0) / levels.length;
    const penalty = profile.offsets.reduce((sum, offset) => sum + offset ** 2, Math.log(profile.temperature) ** 2);
    return error + 0.04 * penalty;
  }

  // Keep the search bounded and prefer the base probabilities when the training labels show no gain.
  let best: JevScoreProfile = { temperature: 1, offsets: [0, 0, 0] };
  let lowestLoss = loss(best);
  for (const temperature of temperatures) {
    for (const low of offsets) {
      for (const high of offsets) {
        const candidate: JevScoreProfile = { temperature, offsets: [low, 0, high] };
        const candidateLoss = loss(candidate);
        if (candidateLoss < lowestLoss - 1e-9) {
          best = candidate;
          lowestLoss = candidateLoss;
        }
      }
    }
  }
  return best;
}
