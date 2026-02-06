/**
 * Список застройщиков с привязкой к регионам.
 * regionIds: ['*'] — застройщик представлен во всех регионах.
 * regionIds: ['moscow', 'mo', ...] — только в перечисленных регионах.
 */
export const developers = [
  { id: '', name: 'Любой застройщик', regionIds: ['*'] },
  { id: 'pik', name: 'ПИК', regionIds: ['*'] },
  { id: 'lsr', name: 'ЛСР', regionIds: ['*'] },
  { id: 'samolyot', name: 'Самолёт', regionIds: ['*'] },
  { id: 'a101', name: 'А101', regionIds: ['*'] },
  { id: 'setl-group', name: 'Setl Group', regionIds: ['*'] },
  { id: 'cd-group', name: 'ЦДС', regionIds: ['*'] },
  { id: 'inteko', name: 'Интеко', regionIds: ['*'] },
  { id: 'donstroy', name: 'Донстрой', regionIds: ['*'] },
  { id: 'samolet-development', name: 'Самолет Девелопмент', regionIds: ['*'] },
  { id: 'level-group', name: 'Level Group', regionIds: ['*'] },
  { id: 'rsk', name: 'РСК', regionIds: ['*'] },
  { id: 'pirogov', name: 'Пирогово', regionIds: ['*'] },
  { id: 'talan', name: 'Талан', regionIds: ['*'] },
  { id: 'sodruzhestvo', name: 'Содружество', regionIds: ['*'] },
  { id: 'granel', name: 'Гранель', regionIds: ['*'] },
  { id: 'smuz', name: 'СМУ-6', regionIds: ['*'] },
  { id: 'kortros', name: 'Кортрос', regionIds: ['*'] },
  { id: 'sibuglem', name: 'Сибуглем', regionIds: ['*'] },
  { id: 'other', name: 'Другой застройщик', regionIds: ['*'] },
];

/**
 * Застройщики, доступные в выбранном регионе.
 */
export function getDevelopersForRegion(regionId, developersList = developers) {
  if (!regionId) return developersList;
  return developersList.filter(
    (d) => d.regionIds.includes('*') || d.regionIds.includes(regionId)
  );
}
