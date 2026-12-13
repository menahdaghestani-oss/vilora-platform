
export const REWARDS = [
  { points: 50, reward: 'قسيمة 10 ريال' },
  { points: 100, reward: 'قسيمة 20 ريال' },
  { points: 250, reward: 'قسيمة 60 ريال' },
  { points: 500, reward: 'قسيمة 140 ريال' },
  { points: 1000, reward: 'قسيمة 300 ريال' },
  { points: 1500, reward: 'خصم 500 ريال على باقة مؤهلة' }
];

export function calculatePoints(eligiblePaidAmount) {
  return Math.floor(Math.max(0, eligiblePaidAmount) / 15);
}

export function getAvailableRewards(points) {
  return REWARDS.filter(reward => points >= reward.points);
}
