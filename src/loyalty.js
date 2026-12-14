
export const POINTS_PER_RIYAL = 1 / 15;

export const REWARDS = [
  { points: 100, reward: 'قسيمة 10 ريال' },
  { points: 250, reward: 'قسيمة 30 ريال' },
  { points: 500, reward: 'قسيمة 70 ريال' },
  { points: 1000, reward: 'قسيمة 150 ريال' },
  { points: 2000, reward: 'قسيمة 320 ريال' }
];

// حساب النقاط من المبلغ المؤهل والمدفوع
export function calculatePoints(eligiblePaidAmount) {
  const amount = Number(eligiblePaidAmount);

  if (!Number.isFinite(amount) || amount <= 0) {
    return 0;
  }

  return Math.floor(amount / 15);
}

// عرض المكافآت التي أصبح العميل مؤهلاً لها
export function getAvailableRewards(points) {
  const balance = Math.max(0, Math.floor(Number(points) || 0));

  return REWARDS.filter(reward => balance >= reward.points);
}

// معرفة المكافأة التالية التي يمكن للعميل الوصول إليها
export function getNextReward(points) {
  const balance = Math.max(0, Math.floor(Number(points) || 0));

  return REWARDS.find(reward => balance < reward.points) || null;
}
