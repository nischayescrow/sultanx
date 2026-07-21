const fs = require('fs');

const progress = JSON.parse(
  fs.readFileSync(
    'C:/Users/Sanket-Win10/Desktop/driftgame_prod.achievement-progress.json',
    'utf8',
  ),
);

const achievements = [
  '6a05a863caffeac3b87b6db7', '6a05a332caffeac3b87b6daa', '6a05aea4caffeac3b87b6dcf',
  '6a05a9fbcaffeac3b87b6dc0', '6a05a504caffeac3b87b6db3', '6a05a9fbcaffeac3b87b6dbc',
  '6a05aea4caffeac3b87b6dd2', '6a05a9fbcaffeac3b87b6dbf', '6a05a332caffeac3b87b6dad',
  '6a05ab73caffeac3b87b6dc3', '6a05aea4caffeac3b87b6dd1', '6a05a0aacaffeac3b87b6da4',
  '6a05ad10caffeac3b87b6dc9', '6a05a332caffeac3b87b6dab', '6a05ad10caffeac3b87b6dcb',
  '6a05ab73caffeac3b87b6dc6', '6a05a863caffeac3b87b6dba', '6a05a9fbcaffeac3b87b6dbd',
  '6a05a504caffeac3b87b6db1', '6a05a9fbcaffeac3b87b6dbe', '6a05ad10caffeac3b87b6dca',
  '6a05a504caffeac3b87b6db2', '6a05a863caffeac3b87b6db9', '6a05ad10caffeac3b87b6dc8',
  '6a05ab73caffeac3b87b6dc2', '6a05a0aacaffeac3b87b6da5', '6a05aea4caffeac3b87b6dd0',
  '6a05ab73caffeac3b87b6dc4', '6a05a0aacaffeac3b87b6da8', '6a05a0aacaffeac3b87b6da7',
  '6a05a863caffeac3b87b6db6', '6a05ab73caffeac3b87b6dc5', '6a05a332caffeac3b87b6dae',
  '6a05a0aacaffeac3b87b6da6', '6a05a332caffeac3b87b6dac', '6a05a863caffeac3b87b6db8',
  '6a05a504caffeac3b87b6db0', '6a05a504caffeac3b87b6db4', '6a05aea4caffeac3b87b6dce',
  '6a05ad10caffeac3b87b6dcc',
];

const oid = (v) => (v && v.$oid ? v.$oid : v);
const achSet = new Set(achievements);

const notInAchievements = progress.filter(
  (d) => d.achievementId && !achSet.has(oid(d.achievementId)),
);

console.log('Total progress docs:', progress.length);
console.log('Achievement list count:', achievements.length);
console.log(
  '\nProgress docs whose achievementId is NOT in achievement list:',
  notInAchievements.length,
);

notInAchievements.forEach((d) => {
  console.log('\n---');
  console.log('progress _id:', oid(d._id));
  console.log('achievementId:', oid(d.achievementId));
  console.log('userId:', oid(d.userId));
  console.log('progress:', d.progress);
  console.log('completedAt:', d.completedAt);
});

const progIds = progress
  .map((d) => d.achievementId && oid(d.achievementId))
  .filter(Boolean);
const inAchNotInProgress = achievements.filter((id) => !progIds.includes(id));
console.log(
  '\nAchievements with NO progress doc:',
  inAchNotInProgress.length ? inAchNotInProgress : 'NONE',
);
