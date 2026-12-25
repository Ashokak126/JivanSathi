export const DAILY_PROMPTS = [
  { id: 'small-joy', text: 'What small thing made you smile today?' },
  { id: 'comfort-food', text: 'What food always makes you feel at home?' },
  { id: 'good-memory', text: 'Share a memory you would happily relive.' },
  { id: 'kindness', text: 'What is one kind thing someone did for you?' },
  { id: 'dream-day', text: 'Describe your idea of a perfect day together.' },
  { id: 'learned', text: 'What is something new you learned recently?' },
  { id: 'gratitude', text: 'What are you grateful for this week?' },
  { id: 'adventure', text: 'What nearby place would you like to explore?' },
  { id: 'song', text: 'Which song has been on your mind lately?' },
  { id: 'future', text: 'What is one simple thing you are looking forward to?' },
] as const;

export function getDailyPrompt(chatId: string, dayId: string): (typeof DAILY_PROMPTS)[number] {
  let hash = 2166136261;
  for (const character of `${dayId}:${chatId}`) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return DAILY_PROMPTS[(hash >>> 0) % DAILY_PROMPTS.length];
}

export function getUtcDayId(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}
