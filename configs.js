export const configs = {
    // 'count': fade by how many tabs were used more recently.
    // 'time':  fade by how long ago the tab was last used.
    'fadeMode': 'count',

    'recentTabsAmount': 5,
    'olderTabsAmount': 5,

    'recentTabsHours': 24, // used within this many hours = recent
    'olderTabsDays': 7,    // used within this many days = older; beyond = oldest

    'recentTabsOpacity': 1.0,
    'olderTabOpacity': 0.65,
    'oldestTabOpacity': 0.3,
}
