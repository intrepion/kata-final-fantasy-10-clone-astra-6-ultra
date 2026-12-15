import { JSDOM } from 'jsdom';
import { act } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { advanceEncounter, createGame, performAction } from '../../src/game';

const edge = vi.hoisted(() => ({ draw: vi.fn(), size: vi.fn(), dispose: vi.fn(), audio: vi.fn() }));
vi.mock('react-dom/client', async (original) => {
  const { default: client } = await original();
  return {
    default: {
      ...client,
      createRoot(...args) {
        edge.root = client.createRoot(...args);
        return edge.root;
      },
    },
  };
});
vi.mock('three', async (original) => {
  const real = await original();
  return {
    ...real,
    WebGLRenderer: class {
      constructor() {
        if (edge.denyWebGL) throw new Error('Hidden renderer fixture');
      }
      domElement = document.createElement('canvas');
      shadowMap = {};
      setPixelRatio() {}
      setSize = edge.size;
      render = edge.draw;
      dispose = edge.dispose;
    },
    Clock: class {
      getDelta() {
        return 0.05;
      }
    },
    Raycaster: class {
      setFromCamera() {}
      intersectObjects(objects) {
        return edge.pick && objects.length ? [{ object: objects[0] }] : [];
      }
    },
  };
});

const key = 'tideborn-pilgrimage-v1';
let dom;
afterEach(async () => {
  if (edge.root) await act(async () => edge.root.unmount());
  edge.root = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dom?.window.close();
});

async function surface({
  fixture,
  webglDenied = false,
  storageDenied = false,
  audioDenied = false,
  renderApp = true,
  reduced = false,
} = {}) {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  dom = new JSDOM('<div id="root"></div>', { url: 'http://127.0.0.1/' });
  const { window } = dom;
  const { document, localStorage, navigator } = window;
  if (fixture)
    localStorage.setItem(key, typeof fixture === 'string' ? fixture : JSON.stringify(fixture));
  if (storageDenied) {
    const deny = () => {
      throw new window.DOMException('Storage unavailable', 'SecurityError');
    };
    vi.spyOn(window.Storage.prototype, 'getItem').mockImplementation(deny);
    vi.spyOn(window.Storage.prototype, 'setItem').mockImplementation(deny);
  }
  let width = 1000,
    height = 660;
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ width, height, left: 0, top: 0 });
  Object.defineProperties(window.HTMLElement.prototype, {
    clientWidth: { get: () => width },
    clientHeight: { get: () => height },
  });
  window.HTMLCanvasElement.prototype.getContext = () => ({
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {},
  });
  const motion = new window.EventTarget();
  motion.matches = reduced;
  window.matchMedia = () => motion;
  class Audio {
    constructor() {
      if (audioDenied) throw new Error('Audio unavailable');
    }
    currentTime = 0;
    async resume() {}
    close() {}
    createGain() {
      return {
        gain: {
          linearRampToValueAtTime() {},
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect(target) {
          return target;
        },
      };
    }
    createOscillator() {
      return {
        frequency: { setValueAtTime() {} },
        connect(node) {
          return node;
        },
        start: edge.audio,
        stop() {},
      };
    }
  }
  const frames = new Map();
  let nextFrame = 1;
  for (const [name, value] of Object.entries({
    window,
    document,
    navigator,
    localStorage,
    AudioContext: Audio,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame(callback) {
      frames.set(nextFrame, callback);
      return nextFrame++;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
  }))
    vi.stubGlobal(name, value);
  edge.denyWebGL = webglDenied;
  edge.pick = false;
  for (const k of ['draw', 'size', 'dispose', 'audio']) edge[k].mockClear();
  if (renderApp)
    await act(async () => {
      await import('../../src/main');
    });
  const $ = (s) => document.querySelector(s);
  const find = (text, root = document) =>
    [...root.querySelectorAll('button')].find((b) =>
      typeof text === 'string'
        ? b.getAttribute('aria-label') === text || b.textContent.trim() === text
        : text.test(b.textContent.trim()),
    );
  return {
    $,
    find,
    document,
    window,
    saved: () => JSON.parse(localStorage.getItem(key)),
    click: (s) =>
      act(async () => {
        $(s).click();
      }),
    button: (text, root = document) =>
      act(async () => {
        const b = find(text, root);
        expect(b, String(text)).toBeDefined();
        b.focus();
        b.click();
      }),
    key: (key, init = {}) =>
      act(async () => {
        (document.activeElement ?? document.body).dispatchEvent(
          new window.KeyboardEvent('keydown', {
            key,
            bubbles: true,
            cancelable: true,
            ...init,
          }),
        );
      }),
    wait: (ms) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      }),
    tick(n = 1) {
      for (let i = 0; i < n; i++) {
        const next = [...frames.values()];
        frames.clear();
        next.forEach((callback) => callback());
      }
    },
    angle(w, h) {
      width = w;
      height = h;
    },
    reduced(value) {
      motion.matches = value;
      motion.dispatchEvent(new window.Event('change'));
    },
    pointer(s, type) {
      $(s).dispatchEvent(
        new window.PointerEvent(type, { clientX: 420, clientY: 400, bubbles: true }),
      );
    },
  };
}

test('battle targeting, skills, guard, panels and reset use the visible controls', async () => {
  const h = await surface();
  expect(h.$('h1').textContent).toMatch(/Sunward Shore/i);
  expect(h.$('.scene-canvas canvas')).not.toBeNull();
  expect(h.saved().turn).toBe(0);
  await h.button('Enable sound');
  expect(edge.audio).toHaveBeenCalled();
  await h.key('ArrowRight');
  await h.key('ArrowLeft');
  await h.key('1', { ctrlKey: true });
  expect(h.saved().turn).toBe(0);
  await h.click('[aria-label^="Target Brineback"]');
  await h.button(/^Attack/);
  await h.wait(1000);
  expect(h.saved().activeHeroId).toBe('lyra');
  await h.key('2');
  expect(h.$('.command-sheet')).not.toBeNull();
  await h.key('Escape');
  expect(h.$('.command-sheet')).toBeNull();
  await h.button(/^Skills/);
  await h.click('[aria-label^="Target Tide Wisp"]');
  await h.button(/^Lumina/, h.$('.command-sheet'));
  await h.wait(1100);
  expect(h.saved().activeHeroId).toBe('rook');
  await h.key('3');
  await h.wait(1100);
  expect(h.saved().turn).toBeGreaterThan(2);
  await h.button('Mute sound');
  await h.button('Journey map');
  expect(h.$('[role="dialog"]').textContent).toMatch(/Verdant Ruins/);
  await h.key('Tab', { shiftKey: true });
  await h.key('Tab');
  await h.key('Escape');
  expect(h.document.activeElement.getAttribute('aria-label')).toBe('Journey map');
  await h.button('Journal');
  await h.button(/^Battle record/, h.$('[role="dialog"]'));
  expect(h.$('[role="log"]').textContent).toMatch(/lumina/i);
  await h.key('Escape');
  await h.button('How to play');
  expect(h.$('[role="dialog"]').textContent).toMatch(/know your enemy/i);
  await act(async () =>
    h.$('.modal-backdrop').dispatchEvent(new h.window.MouseEvent('mousedown', { bubbles: true })),
  );
  expect(h.$('[role="dialog"]')).toBeNull();
  await h.button('Game settings');
  await h.button('New journey', h.$('[role="dialog"]'));
  await h.button('Keep playing', h.$('[role="dialog"]'));
  expect(h.saved().turn).toBeGreaterThan(2);
  await h.button('New journey', h.$('[role="dialog"]'));
  await h.button('Yes, start over', h.$('[role="dialog"]'));
  expect(h.saved().turn).toBe(0);
});

test('healing, revival and growth persist through the actual menus', async () => {
  const fixture = createGame();
  fixture.party[0].hp = 140;
  fixture.party[2].hp = 0;
  fixture.ap = 8;
  const h = await surface({ fixture, reduced: true });
  await h.button(/^Items/);
  await h.button(/^Potion/, h.$('.command-sheet'));
  await h.button(/^Kael/, h.$('.command-sheet'));
  await h.wait(1000);
  expect(h.saved().party[0].hp).toBeGreaterThan(140);
  await h.key('4');
  await h.button(/^Phoenix Feather/, h.$('.command-sheet'));
  await h.button(/^Rook/, h.$('.command-sheet'));
  await h.wait(1100);
  expect(h.saved().party[2].hp).toBeGreaterThan(0);
  await h.button('Constellation grid');
  await h.click('.hero-tabs [role="tab"]:nth-child(2)');
  await h.button(/^Vitality/, h.$('[role="dialog"]'));
  expect(h.saved().ap).toBeLessThan(8);
  expect(h.saved().upgrades.lyra.length).toBe(1);
  await h.button('Close dialog');
});

test('the scene projects anchors, resolves picks, resizes and disposes both motion styles', async () => {
  const h = await surface({ renderApp: false });
  const { BattleScene } = await import('../../src/scene');
  const div = h.$('#root');
  const scene = new BattleScene(div);
  const hero = { id: 'kael', hp: 10 };
  const foe = { id: 'test-crab', hp: 7, maxHp: 10 };
  const second = { id: 'test-wing', hp: 3, maxHp: 5 };
  scene.setState({ stage: 0, activeHero: 'kael', enemies: [foe, second], heroes: [hero] });
  expect(scene.getAnchor(hero.id)).toEqual({ x: expect.any(Number), y: expect.any(Number) });
  expect(scene.getAnchor(foe.id)).not.toBeNull();
  expect(scene.getAnchor(second.id)).not.toBeNull();
  expect(scene.getAnchor('no-such-target')).toBeNull();
  const chosen = vi.fn();
  scene.onTarget = chosen;
  h.pointer('canvas', 'pointerdown');
  expect(chosen).not.toHaveBeenCalled();
  h.pointer('canvas', 'pointermove');
  expect(h.$('canvas').style.cursor).toBe('default');
  edge.pick = true;
  h.pointer('canvas', 'pointermove');
  h.pointer('canvas', 'pointerdown');
  expect(chosen).toHaveBeenCalledWith(foe.id);
  expect(h.$('canvas').style.cursor).toBe('crosshair');
  for (const [kind, actor, target] of [
    ['attack', hero.id, foe.id],
    ['guard', hero.id],
    ['mend', hero.id, hero.id],
    ['ember', hero.id, second.id],
    ['spark', hero.id, foe.id],
    ['lumina', hero.id, foe.id],
    ['water', hero.id, foe.id],
    ['summon', hero.id, foe.id],
    ['attack', foe.id, hero.id],
  ])
    scene.playAction(kind, actor, target);
  h.tick(44);
  for (const stage of [1, 2, 0]) {
    scene.setState({
      stage,
      activeHero: null,
      enemies: [{ ...foe, hp: 0 }],
      heroes: [{ ...hero, hp: 0 }],
    });
  }
  expect(scene.getAnchor(foe.id)).toBeNull();
  h.reduced(true);
  scene.playAction('attack', null);
  h.tick(18);
  h.angle(1200, 520);
  scene.resize();
  expect(edge.size).toHaveBeenLastCalledWith(1200, 520, false);
  expect(edge.draw).toHaveBeenCalled();
  scene.destroy();
  expect(edge.dispose).toHaveBeenCalledOnce();
  scene.resize();
  expect(h.$('canvas')).toBeNull();
});

test('a blocked save, audio device or graphics device does not hide the battle interface', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  const h = await surface({ webglDenied: true, storageDenied: true, audioDenied: true });
  expect(consoleError).toHaveBeenCalledWith(
    expect.stringMatching(/unable to create/i),
    expect.any(Error),
  );
  expect(h.$('.scene-canvas canvas')).toBeNull();
  expect(h.$('h1').textContent).toMatch(/Sunward Shore/i);
  await h.button('Enable sound');
  expect(h.document.body.textContent).toMatch(/audio is unavailable/i);
  await h.button('Game settings');
  expect(h.$('[role="dialog"]').textContent).toMatch(/local autosave/i);
});

test('victory advances another encounter', async () => {
  const fixture = createGame();
  fixture.phase = 'victory';
  fixture.activeHeroId = null;
  fixture.reward = { gil: 10, ap: 4, title: 'Finished shore' };
  fixture.enemies.forEach((enemy) => {
    enemy.hp = 0;
  });
  const h = await surface({ fixture });
  expect(h.document.body.textContent).toMatch(/victory/i);
  await h.button(/continue|journey onward|set sail/i);
  expect(h.saved().encounterIndex).toBe(1);
});

test('Lyra targets injured allies and summons once before leaving the encounter', async () => {
  const fixture = performAction(createGame(), { type: 'guard' });
  fixture.party[0].hp = 260;
  fixture.party[1].overdrive = 100;
  const h = await surface({ fixture, reduced: true });
  await h.button(/^Skills/);
  await h.button(/^Mending Light/, h.$('.command-sheet'));
  expect(h.find(/^Lyra/, h.$('.command-sheet')).disabled).toBe(true);
  await h.button(/^Kael/, h.$('.command-sheet'));
  await h.wait(1100);
  expect(h.saved().party[0].hp).toBeGreaterThan(260);
  expect(h.saved().party[1].mp).toBeLessThan(fixture.party[1].mp);

  for (let turn = 0; h.saved().activeHeroId !== 'lyra' && turn < 6; turn++) {
    await h.button(/^Guard/);
    await h.wait(1100);
  }
  expect(h.saved().activeHeroId).toBe('lyra');
  await h.button(/^Summon/);
  await h.wait(1500);
  expect(h.saved().summonUsed).toBe(true);
  expect(h.find(/^Summon/).disabled).toBe(true);
  expect(h.saved().log.join(' ')).toMatch(/calls Auralis/);
});

test('defeat retries without losing earned progress', async () => {
  const fixture = createGame();
  fixture.phase = 'defeat';
  fixture.activeHeroId = null;
  fixture.gil = 812;
  fixture.ap = 6;
  fixture.party.forEach((hero) => (hero.hp = 0));
  const h = await surface({ fixture });
  expect(h.$('h2').textContent).toMatch(/Even the tide retreats/);
  await h.button('Retry this encounter');
  expect(h.saved()).toMatchObject({ phase: 'battle', encounterIndex: 0, gil: 812, ap: 6 });
  expect(h.saved().party.every((hero) => hero.hp === hero.maxHp)).toBe(true);
});

test('the final encounter offers progression, ending, and a fresh journey', async () => {
  const clear = (battle) => {
    battle.enemies.forEach((foe) => (foe.hp = 1));
    return performAction(battle, { type: 'skill', skillId: 'crescent' });
  };
  const fixture = clear(advanceEncounter(clear(advanceEncounter(clear(createGame())))));
  const h = await surface({ fixture });
  await h.button('Spend ability points');
  expect(h.$('[role="dialog"]').textContent).toMatch(/constellation/i);
  await h.button('Close dialog');
  await h.button('Finish the pilgrimage');
  expect(h.saved().phase).toBe('ending');
  expect(h.$('h2').textContent).toMatch(/The sea remembers/);
  await h.button('Journey map');
  expect(h.$('[role="dialog"]').textContent).toMatch(/Temple of the Tides/i);
  await h.key('Escape');
  await h.button('Begin a new journey');
  expect(h.saved()).toMatchObject({ phase: 'battle', encounterIndex: 0, turn: 0 });
});

test('navigation shortcuts keep keyboard focus and invalid saved runs fall back cleanly', async () => {
  const h = await surface({ fixture: { version: 2 } });
  expect(h.saved()).toMatchObject({ phase: 'battle', turn: 0 });
  await h.click('.chapter-menu');
  expect(h.$('[role="dialog"]')).not.toBeNull();
  await h.key('Escape');
  await h.button('View full battle log');
  const journal = h.$('[role="dialog"]');
  expect(journal.querySelector('[role="log"]')).not.toBeNull();
  await h.button('Our story', journal);
  expect(journal.textContent).toMatch(/the tide has stopped singing/i);
  await h.key('Escape');
  await h.click('.page-footer > button:first-of-type');
  expect(h.$('[role="dialog"]').textContent).toMatch(/know your enemy/i);
});

test('commands toggle, focused dialogs wrap, and Overdrive finishes a battle', async () => {
  const fixture = createGame();
  fixture.party[0].overdrive = 100;
  fixture.enemies.forEach((foe) => (foe.hp = 1));
  const h = await surface({ fixture, reduced: true });

  for (const [label, key] of [
    [/^Skills/, '2'],
    [/^Items/, '4'],
  ]) {
    await h.button(label);
    expect(h.$('.command-sheet')).not.toBeNull();
    await h.button(label);
    expect(h.$('.command-sheet')).toBeNull();
    await h.key(key);
    expect(h.$('.command-sheet')).not.toBeNull();
    await h.key(key);
    expect(h.$('.command-sheet')).toBeNull();
  }
  await h.button(/^Skills/);
  await h.button('Close commands', h.$('.command-sheet'));
  expect(h.$('.command-sheet')).toBeNull();

  await h.button('Show journey map');
  const dialog = h.$('[role="dialog"]');
  const buttons = [...dialog.querySelectorAll('button:not(:disabled), [href], [tabindex="0"]')];
  buttons.at(-1).focus();
  await h.key('Tab');
  expect(h.document.activeElement).toBe(buttons[0]);
  await act(async () =>
    dialog.dispatchEvent(new h.window.MouseEvent('mousedown', { bubbles: true })),
  );
  expect(h.$('[role="dialog"]')).toBe(dialog);
  await h.key('Escape');

  await h.button(/^Overdrive/);
  await h.wait(1300);
  expect(h.saved().phase).toBe('victory');
  expect(h.saved().party[0].overdrive).toBe(0);
  expect(h.saved().log.join(' ')).toMatch(/Horizon Break/);
});
