(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Every job on the staff. Up to MAX_COACHES people work under the head coach. Analysts and scouts are not coaches and
  // are not counted. `max` is how many can share a job, `pay` scales the wage, `strengths` is what a person can be best at.
  const MAX_COACHES = 20;
  const GROUPS = ['Guards', 'Wings', 'Bigs', 'Young players'];

  const STAFF_POSTS = {
    headCoach: { label: 'Head coach', many: 'Head coaches', effect: 'Chemistry, tactics and training', max: 1, pay: 1 },
    assistantOffense: { label: 'Assistant, offense', many: 'Assistants, offense', effect: 'Learning your offense, match nights', max: 1, pay: 1, strengths: 'offense' },
    assistantDefense: { label: 'Assistant, defense', many: 'Assistants, defense', effect: 'Learning your defense, match nights', max: 1, pay: 1, strengths: 'defense' },
    shootingCoach: { label: 'Shooting coach', many: 'Shooting coaches', effect: 'Shooting growth', max: 3, pay: 0.6, strengths: GROUPS },
    skillsCoach: { label: 'Skills coach', many: 'Skills coaches', effect: 'Dribbling and passing growth', max: 3, pay: 0.6, strengths: GROUPS },
    defenseCoach: { label: 'Defensive coach', many: 'Defensive coaches', effect: 'Defense and IQ growth', max: 3, pay: 0.6, strengths: GROUPS },
    fitnessCoach: { label: 'Fitness coach', many: 'Fitness coaches', effect: 'Physical growth', max: 3, pay: 0.6, strengths: GROUPS },
    developmentCoach: { label: 'Development coach', many: 'Development coaches', effect: 'Big leaps by young players', max: 3, pay: 0.6, strengths: GROUPS },
    filmCoach: { label: 'Film coach', many: 'Film coaches', effect: 'How fast players learn your tactics', max: 2, pay: 0.6, strengths: GROUPS },
    trainer: { label: 'Athletic trainer', many: 'Athletic trainers', effect: 'Fitness and injuries', max: 2, pay: 0.8, strengths: ['Fresh legs', 'Quick returns', 'Preventing injuries'] },
    scoutLead: { label: 'Lead scout', many: 'Lead scouts', effect: 'Scouting speed and suggestions', max: 1, pay: 0.8, strengths: ['Prospects', 'Pros'], office: true },
    gameAnalyst: { label: 'Analyst, games', many: 'Analysts, games', effect: 'Match nights', max: 2, pay: 0.4, strengths: ['Offense', 'Defense'], office: true },
    scoutAnalyst: { label: 'Analyst, scouting', many: 'Analysts, scouting', effect: 'Scouting speed', max: 2, pay: 0.4, strengths: ['Prospects', 'Pros'], office: true }
  };

  Object.assign(GM.data, { MAX_COACHES, STAFF_POSTS });
})(window.GM = window.GM || {});
