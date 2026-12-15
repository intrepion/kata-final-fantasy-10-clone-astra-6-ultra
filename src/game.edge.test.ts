import { describe, expect, it } from 'vitest';
import {
  advanceEncounter,
  createGame,
  getAvailableSkills,
  performAction,
  restartEncounter,
  upgradeHero,
  validateSave,
  type GameState,
} from './game';

describe('rare battle commands', () => {
  it('sweeps all living fiends and spends MP only on a valid skill', () => {
    const state = createGame();
    const kael = state.party[0];
    const sweep = performAction(state, { type: 'skill', skillId: 'crescent' });
    expect(sweep.enemies.map((foe) => foe.hp)).toEqual(
      state.enemies.map((foe) => foe.hp - Math.round(kael.power * 1.1)),
    );
    expect(sweep.party[0].mp).toBe(kael.mp - 10);
    state.enemies.forEach((foe) => (foe.hp = 0));
    expect(performAction(state, { type: 'skill', skillId: 'breaking-tide' })).toBe(state);
  });

  it('lets Lyra mend herself by default, but not a healthy or fallen ally', () => {
    const state = performAction(createGame(), { type: 'guard' });
    const lyra = state.party[1];
    expect(state.activeHeroId).toBe('lyra');
    expect(performAction(state, { type: 'skill', skillId: 'mend' })).toBe(state);
    state.party[2].hp = 0;
    expect(performAction(state, { type: 'skill', skillId: 'mend', targetId: 'rook' })).toBe(state);
    lyra.hp -= 120;
    const healed = performAction(state, { type: 'skill', skillId: 'mend' });
    expect(healed.party[1].hp).toBe(lyra.maxHp);
    expect(healed.party[1].mp).toBe(lyra.mp - 10);
    expect(healed.party[2].hp).toBe(0);
  });

  it('applies the distinct Lyra and Rook Overdrives without reviving fallen allies', () => {
    const state = performAction(createGame(), { type: 'guard' });
    const lyra = state.party[1];
    lyra.overdrive = 100;
    lyra.hp -= 150;
    state.party[2].hp = 0;
    const dawn = performAction(state, { type: 'overdrive' });
    expect(dawn.events.some((event) => event.text.includes('Dawn’s Embrace'))).toBe(true);
    expect(dawn.party[1]).toMatchObject({ hp: lyra.maxHp, overdrive: 0 });
    expect(dawn.party[2].hp).toBe(0);
    const rookTurn = performAction(state, { type: 'item', item: 'phoenix', targetId: 'rook' });
    const rook = rookTurn.party[2];
    const astralState = { ...rookTurn, activeHeroId: rook.id };
    rook.overdrive = 100;
    const astral = performAction(astralState, { type: 'overdrive' });
    expect(astral.events.some((event) => event.text.includes('Astral Tempest'))).toBe(true);
    expect(astral.party[2].overdrive).toBe(0);
  });

  it('uses Tidal Reckoning on the boss’s third action and respects party guard', () => {
    const base = createGame();
    const clear = (state: GameState) => {
      for (const enemy of state.enemies) enemy.hp = 1;
      return performAction(state, { type: 'skill', skillId: 'crescent' });
    };
    const boss = advanceEncounter(clear(advanceEncounter(clear(base))));
    expect(boss.encounterIndex).toBe(2);
    expect(boss.enemies[0].kind).toBe('boss');
    boss.enemies[0].turnsTaken = 2;
    boss.enemies[0].nextTurn = 1;
    boss.party[1].nextTurn = 20;
    boss.party[2].nextTurn = 22;
    const next = performAction(boss, { type: 'guard' });
    const surge = next.events.filter((event) => event.text.includes('Tidal Reckoning'));
    expect(surge.map((event) => event.targetId)).toEqual(['kael', 'lyra', 'rook']);
    expect(surge[0].amount).toBe(Math.round(boss.enemies[0].power * 0.85 * 0.4));
    expect(surge[1].amount).toBe(Math.round(boss.enemies[0].power * 0.85));
  });

  it('keeps state unchanged for unavailable actions outside their valid context', () => {
    const state = createGame();
    expect(restartEncounter(state)).toBe(state);
    expect(performAction(state, { type: 'item', item: 'ether' })).toBe(state);
    const ending = { ...state, phase: 'ending' as const };
    expect(upgradeHero(ending, 'kael', 'vitality')).toBe(ending);
    expect(getAvailableSkills(ending)).toEqual([]);
  });
});

describe('save record validation', () => {
  const patches: Array<[string, (save: GameState) => unknown]> = [
    ['unknown phase', (save) => ({ ...save, phase: 'paused' })],
    ['non-integer encounter', (save) => ({ ...save, encounterIndex: 0.5 })],
    ['non-integer turn', (save) => ({ ...save, turn: 1.5 })],
    ['invalid resources', (save) => ({ ...save, ap: -1 })],
    ['missing hero', (save) => ({ ...save, party: save.party.slice(1) })],
    ['duplicate hero', (save) => ({ ...save, party: [save.party[0], ...save.party.slice(0, 2)] })],
    [
      'invalid hero role',
      (save) => ({ ...save, party: [{ ...save.party[0], role: [] }, ...save.party.slice(1)] }),
    ],
    [
      'invalid hero MP',
      (save) => ({ ...save, party: [{ ...save.party[0], mp: 10_000 }, ...save.party.slice(1)] }),
    ],
    [
      'out-of-range Overdrive',
      (save) => ({
        ...save,
        party: [{ ...save.party[0], overdrive: 101 }, ...save.party.slice(1)],
      }),
    ],
    ['wrong enemy roster', (save) => ({ ...save, enemies: [...save.enemies].reverse() })],
    [
      'invalid enemy weakness',
      (save) => ({ ...save, enemies: [{ ...save.enemies[0], weakness: '' }, save.enemies[1]] }),
    ],
    [
      'invalid enemy speed',
      (save) => ({ ...save, enemies: [{ ...save.enemies[0], speed: 0 }, save.enemies[1]] }),
    ],
    [
      'non-integer inventory',
      (save) => ({ ...save, inventory: { ...save.inventory, ether: 0.5 } }),
    ],
    ['invalid summon marker', (save) => ({ ...save, summonUsed: 1 })],
    ['invalid log entry', (save) => ({ ...save, log: [2] })],
    ['invalid event amount', (save) => ({ ...save, events: [{ ...save.events[0], amount: -1 }] })],
    ['invalid reward', (save) => ({ ...save, reward: { title: [], gil: 1, ap: 1 } })],
    [
      'enemy earlier than active hero',
      (save) => ({
        ...save,
        clock: 3,
        party: [{ ...save.party[0], nextTurn: 3 }, ...save.party.slice(1)],
        enemies: [{ ...save.enemies[0], nextTurn: 1 }, save.enemies[1]],
      }),
    ],
    [
      'victory with surviving enemy',
      (save) => ({
        ...save,
        phase: 'victory',
        activeHeroId: null,
        reward: { title: 'Victory', gil: 1, ap: 1 },
      }),
    ],
    ['defeat with surviving hero', (save) => ({ ...save, phase: 'defeat', activeHeroId: null })],
  ];
  it.each(patches)('rejects %s', (_, change) => {
    const save = createGame();
    expect(validateSave(save)).toEqual(save);
    expect(validateSave(change(save))).toBeNull();
    expect(validateSave(save)).toEqual(save);
  });
});
