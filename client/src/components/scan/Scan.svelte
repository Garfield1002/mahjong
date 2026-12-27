<script lang="ts">
  /**
   * Score a real hand: photograph it, fix what was misread, say how it was won.
   * The photo is read on this device and never leaves it.
   */
  import { createEventDispatcher, onDestroy, onMount, tick } from 'svelte';
  import Landscape from '../Landscape.svelte';
  import Tile from '../Tile.svelte';
  import TileKeys from './TileKeys.svelte';
  import { Reader, type Zone } from '../../lib/scan/reader';
  import { doraRows, handRow, newTile, scoreRow, shortBy, type RowTile, type Situation } from '../../lib/scan/hand';
  import { pack, unpack, type SavedHand } from '../../lib/physical';
  import type { Seen } from '../../lib/scan/see';
  import { doraFromIndicator, doraKinds, windKanji, windName, yakuEnglish } from '../../lib/tiles';
  import { yakuCard } from '../../lib/ui';
  import { YAKU_CARDS } from '../../lib/course/yakuCards';

  /** scoring for a table: how the hand was won is known, and `use` hands it back */
  export let at: Pick<Situation, 'tsumo' | 'seat' | 'round' | 'riichi'> | null = null;
  /** a hand already entered, to change */
  export let saved: SavedHand | null = null;
  const dispatch = createEventDispatcher<{ use: SavedHand; close: void }>();
  const leave = (e: Event) => {
    if (!at) return; // the link leads home
    e.preventDefault();
    dispatch('close');
  };

  type Where = 'hand' | 'dora';
  type RowName = 'hand' | 'dora' | 'ura';

  let step: 'shoot' | 'edit' = 'shoot';
  let reader: Reader | null = null;

  // ---- the camera ----
  // a row of fourteen tiles is long: a phone takes it on its side, whether or not its screen turns too
  const UPRIGHT: Record<Where, Zone> = { dora: { x: 0.04, y: 0.16, w: 0.56, h: 0.17 }, hand: { x: 0.02, y: 0.42, w: 0.96, h: 0.26 } };
  const FLAT: Record<Where, Zone> = { dora: { x: 0.04, y: 0.13, w: 0.38, h: 0.3 }, hand: { x: 0.03, y: 0.54, w: 0.8, h: 0.42 } };
  let vw = 390, vh = 844;
  /** an upright screen: everything over the camera is drawn a quarter turn round, to read with the phone's top to the left */
  $: turned = vh > vw && vw < 600 && camera !== 'off';
  $: flat = turned || (vw > vh && vh <= 500);
  $: FRAME = flat ? FLAT : UPRIGHT;
  let video: HTMLVideoElement;
  let stream: MediaStream | null = null;
  let camera: 'asking' | 'on' | 'off' = 'asking';
  let gone = false;
  let asked = 0;

  async function openCamera() {
    const mine = ++asked;
    picked = null;
    step = 'shoot';
    camera = 'asking';
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 3840 }, height: { ideal: 2160 } } });
      if (gone || mine !== asked) return s.getTracks().forEach((t) => t.stop());
      stream = s;
      camera = 'on';
      await tick();
      video.srcObject = s;
      await video.play();
    } catch {
      if (mine === asked) camera = 'off'; // no camera or not allowed: a photo can still be chosen
    }
  }
  function closeCamera() {
    asked++;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  onMount(() => {
    reader = new Reader();
    if (saved) step = 'edit';
    else void openCamera();
  });
  onDestroy(() => {
    gone = true;
    closeCamera();
    reader?.close();
    doraKinds.set(new Set());
  });

  // ---- the photo and its two zones ----
  let photo: HTMLCanvasElement | null = null;
  let photoUrl = '';
  let zones: Record<Where, Zone> = { hand: { ...UPRIGHT.hand }, dora: { ...UPRIGHT.dora } };
  let seen: Record<Where, Seen[]> = { hand: [], dora: [] };
  let reading = 0;
  let trouble = '';
  /** what to run again when the reader failed */
  let again: (() => void) | null = null;
  const failed = (f: () => void) => ((trouble = "The tile reader didn't load"), (again = f));
  /** each reading of a zone; an older one that comes back late is dropped */
  const turn: Record<Where, number> = { hand: 0, dora: 0 };

  /** `quarter`: the picture was taken on its side, so stand it up */
  function keep(source: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, quarter = false) {
    const k = Math.min(1, 3600 / Math.max(sw, sh));
    const c = document.createElement('canvas');
    const w = Math.round(sw * k), h = Math.round(sh * k);
    [c.width, c.height] = quarter ? [h, w] : [w, h];
    const g = c.getContext('2d', { willReadFrequently: true })!;
    if (quarter) g.setTransform(0, -1, 1, 0, 0, w);
    g.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
    photo = c;
    photoUrl = c.toDataURL('image/jpeg', 0.8);
    closeCamera();
    rowsOf = { hand: [], dora: [], ura: [] };
    seen = { hand: [], dora: [] };
    winId = null;
    picked = null;
    trouble = '';
    again = null;
    before = null;
    step = 'edit';
  }

  function shoot() {
    // what the screen shows: the middle of the picture, cut to the screen's shape
    const { videoWidth: pw, videoHeight: ph, clientWidth: cw, clientHeight: ch } = video;
    if (!pw) return;
    const k = Math.max(cw / pw, ch / ph);
    const sw = cw / k, sh = ch / k;
    // only the part the frames are in
    const top = FRAME.dora.y - 0.06, tall = Math.min(1, FRAME.hand.y + FRAME.hand.h + 0.04) - top;
    const x = (pw - sw) / 2, y = (ph - sh) / 2;
    // turned, the frames' top is the screen's right
    if (turned) keep(video, x + (1 - top - tall) * sw, y, tall * sw, sh, true);
    else keep(video, x, y + top * sh, sw, tall * sh);
    const cut = (z: Zone): Zone => ({ ...z, y: (z.y - top) / tall, h: z.h / tall });
    zones = { hand: cut(FRAME.hand), dora: cut(FRAME.dora) };
    void read('dora');
    void read('hand');
  }

  async function choose(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      keep(img, 0, 0, img.naturalWidth, img.naturalHeight);
    } catch {
      trouble = "That file isn't a picture this browser can open";
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
    void find();
  }

  /** a chosen photo wasn't framed: look for the zones first */
  async function find() {
    if (!photo) return;
    const mine = photo;
    let found = true;
    reading++;
    try {
      const z = await reader!.zones(mine);
      if (photo !== mine) return;
      trouble = '';
      again = null;
      if (z) (zones = { hand: z.hand, dora: z.dora }), (found = z.found);
    } catch {
      if (photo === mine) failed(find);
      return;
    } finally {
      reading--;
    }
    // whatever lies in an empty zone is no indicator
    if (found) void read('dora');
    void read('hand');
  }

  async function read(where: Where) {
    if (!photo || !reader) return;
    const mine = ++turn[where];
    const from = photo;
    reading++;
    picked = null;
    try {
      const s = await reader.tiles(photo, zones[where], where === 'hand' ? 640 : 384);
      if (turn[where] !== mine || photo !== from) return;
      trouble = '';
      again = null;
      seen = { ...seen, [where]: s };
      if (where === 'hand') {
        rowsOf = { ...rowsOf, hand: handRow(s) };
        winId = null;
      } else rowsOf = { ...rowsOf, ...doraRows(s) };
    } catch {
      if (turn[where] === mine && photo === from) failed(() => (void read('dora'), void read('hand')));
    } finally {
      reading--;
    }
  }

  /** what a moved zone replaces, to take back */
  let before: { zones: typeof zones; rowsOf: typeof rowsOf; seen: typeof seen; winId: number | null } | null = null;
  function undo() {
    if (!before) return;
    clearTimeout(nudging);
    nudging = undefined;
    turn.hand++;
    turn.dora++;
    ({ zones, rowsOf, seen, winId } = before);
    before = null;
    picked = null;
  }

  // Drag a zone, or its corner. A finger moves it by its tab: elsewhere on the photo it scrolls the page.
  let shot: HTMLDivElement;
  let drag: { where: Where; corner: boolean; x: number; y: number; z: Zone; on: boolean } | null = null;
  function grab(e: PointerEvent, where: Where, corner: boolean, tab = false) {
    if (e.pointerType === 'touch' && !corner && !tab) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { where, corner, x: e.clientX, y: e.clientY, z: { ...zones[where] }, on: false };
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return; // a tap that slipped
    if (!drag.on) before = { zones, rowsOf, seen, winId };
    drag.on = true;
    const b = shot.getBoundingClientRect();
    const dx = (e.clientX - drag.x) / b.width, dy = (e.clientY - drag.y) / b.height;
    const { z } = drag;
    const lim = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    zones = {
      ...zones,
      [drag.where]: drag.corner
        ? { ...z, w: lim(z.w + dx, 0.08, 1 - z.x), h: lim(z.h + dy, 0.05, 1 - z.y) }
        : { ...z, x: lim(z.x + dx, 0, 1 - z.w), y: lim(z.y + dy, 0, 1 - z.h) },
    };
  }
  function drop() {
    if (!drag) return;
    const { where, on } = drag;
    drag = null;
    if (on) void read(where);
  }
  let nudging: ReturnType<typeof setTimeout> | undefined;
  function nudge(e: KeyboardEvent, where: Where) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    if (!nudging) before = { zones, rowsOf, seen, winId };
    clearTimeout(nudging);
    nudging = setTimeout(() => ((nudging = undefined), void read(where)), 400);
    const z = zones[where], k = 0.02;
    const lim = (v: number, hi: number) => Math.min(hi, Math.max(0, v));
    zones = { ...zones, [where]: e.shiftKey ? { ...z, w: Math.max(0.08, lim(z.w + d[0]! * k, 1 - z.x)), h: Math.max(0.05, lim(z.h + d[1]! * k, 1 - z.y)) } : { ...z, x: lim(z.x + d[0]! * k, 1 - z.w), y: lim(z.y + d[1]! * k, 1 - z.h) } };
  }

  // ---- the tiles ----
  const old = saved && unpack(saved);
  let rowsOf: Record<RowName, RowTile[]> = old ? { hand: old.hand, dora: old.dora, ura: old.ura } : { hand: [], dora: [], ura: [] };
  let winId: number | null = old ? old.winId : null;
  /** the tile being edited, or (id null) the place where new ones go */
  let picked: { row: RowName; id: number | null; at: number } | null = null;

  $: pickedTile = picked?.id != null ? (rowsOf[picked.row].find((t) => t.id === picked!.id) ?? null) : null;
  $: pickedAt = pickedTile && picked ? rowsOf[picked.row].indexOf(pickedTile) : -1;
  const select = (row: RowName, t: RowTile) => (picked = picked?.id === t.id ? null : { row, id: t.id, at: 0 });
  const change = (row: RowName, f: (l: RowTile[]) => RowTile[]) => {
    before = null;
    rowsOf = { ...rowsOf, [row]: f(rowsOf[row]) };
  };

  // the sheet covers the bottom of the screen: keep what's being edited above it, and the keyboard in it
  let page: HTMLDivElement;
  let sheet: HTMLDivElement;
  const spot = () => page?.querySelector<HTMLElement>('.slot.on, .more.on');
  async function reveal(_: unknown) {
    await tick();
    if (!picked || !sheet || !page) return;
    if (!sheet.contains(document.activeElement)) sheet.focus({ preventScroll: true });
    const b = spot()?.getBoundingClientRect(), s = sheet.getBoundingClientRect();
    if (!b) return;
    const low = s.left > b.right ? innerHeight - 12 : s.top - 12;
    if (b.bottom > low) page.scrollTop += b.bottom - low;
    else if (b.top < 8) page.scrollTop += b.top - 8;
  }
  $: void reveal(picked);
  function done() {
    const at = spot();
    picked = null;
    (at?.matches('button') ? at : at?.querySelector('button'))?.focus({ preventScroll: true });
  }
  const edit = (f: (t: RowTile) => RowTile) => {
    const p = picked;
    if (p) change(p.row, (l) => l.map((t) => (t.id === p.id ? { ...f(t), sure: 1 } : t)));
  };
  function pick(e: CustomEvent<{ kind: number; red: boolean }>) {
    if (!picked) return;
    const { kind, red } = e.detail;
    if (picked.id !== null) return edit((t) => ({ ...t, kind, red, back: false }));
    const { row, at } = picked;
    if (row !== 'hand' && rowsOf[row].length >= 5) return;
    change(row, (l) => [...l.slice(0, at), newTile(kind, red), ...l.slice(at)]);
    picked = { row, id: null, at: at + 1 };
  }
  function remove() {
    if (!picked || !pickedTile) return;
    const { row, id } = picked;
    const next = rowsOf[row][pickedAt + 1] ?? rowsOf[row][pickedAt - 1];
    if (winId === id) winId = null;
    change(row, (l) => l.filter((t) => t.id !== id));
    picked = next ? { row, id: next.id, at: 0 } : null;
  }
  function shift(by: 1 | -1) {
    const i = pickedAt, j = i + by;
    if (!picked || i < 0) return;
    change(picked.row, (l) => {
      if (j < 0 || j >= l.length) return l;
      const n = [...l];
      [n[i], n[j]] = [n[j]!, n[i]!];
      // gaps belong to the places, not the tiles
      return n.map((t, k) => ({ ...t, gap: l[k]!.gap }));
    });
  }

  // ---- how it was won ----
  let s: Situation = { tsumo: false, seat: 27, round: 27, riichi: 0, ippatsu: false, last: false, kan: false, first: false, honba: 0, sticks: 0, ...saved?.s, ...(saved && at && saved.s.tsumo !== at.tsumo ? { kan: false, first: false } : {}), ...at };
  // what can't happen together: the tile after a kan is no last discard, and a kan ends ippatsu
  function toggle(k: 'ippatsu' | 'last' | 'kan') {
    const v = !s[k];
    s = { ...s, [k]: v };
    if (v && k !== 'kan') s.kan = s.kan && k === 'ippatsu' && !s.tsumo;
    if (v && k === 'kan') (s.last = false), (s.ippatsu = s.ippatsu && !s.tsumo);
  }
  const wonBy = (tsumo: boolean) => s.tsumo !== tsumo && (s = { ...s, tsumo, kan: false, first: false });
  $: result = scoreRow(rowsOf.hand, winId, rowsOf.dora, rowsOf.ura, s);
  $: hand = result.hand;
  $: score = result.score;
  $: closed = hand.groups.every((g) => g.type === 'ankan');
  $: hasKan = hand.groups.some((g) => g.n === 4);
  $: riichi = closed ? s.riichi : 0;
  $: doraKinds.set(new Set([...rowsOf.dora, ...(riichi ? rowsOf.ura : [])].map((t) => doraFromIndicator(t.kind))));
  /** the row cut into its calls and what's between them, so a call never breaks over two lines */
  $: parts = (() => {
    const out: { at: number; tiles: RowTile[]; call: boolean }[] = [];
    let i = 0;
    for (const g of [...hand.groups].sort((a, b) => a.at - b.at)) {
      if (g.at > i) out.push({ at: i, tiles: rowsOf.hand.slice(i, g.at), call: false });
      out.push({ at: g.at, tiles: rowsOf.hand.slice(g.at, g.at + g.n), call: true });
      i = g.at + g.n;
    }
    if (i < rowsOf.hand.length) out.push({ at: i, tiles: rowsOf.hand.slice(i), call: false });
    return out;
  })();
  $: short = shortBy(rowsOf.hand, hand);
  $: pay = !score
    ? ''
    : score.payments.ron
      ? `${score.payments.ron.toLocaleString()} from the discarder`
      : score.dealer
        ? `${score.payments.tsumoEach!.toLocaleString()} from each`
        : `${score.payments.tsumoEach!.toLocaleString()} each, ${score.payments.tsumoDealer!.toLocaleString()} from the dealer`;

  const ZONES: Where[] = ['dora', 'hand'];
  const COUNTERS: ['Honba' | 'Riichi sticks', 'honba' | 'sticks'][] = [['Honba', 'honba'], ['Riichi sticks', 'sticks']];
  $: indicatorRows = (riichi ? ['dora', 'ura'] : ['dora']) as ('dora' | 'ura')[];
  let width = 360;
  const TILE = 36;
  $: size = Math.min(TILE, Math.floor((width - 9 * 2) / 9));
  const WINDS = [27, 28, 29, 30];
  const outline = (q: Seen['quad']) => q.map((p) => p.join(',')).join(' ');
</script>

<svelte:window bind:innerWidth={vw} bind:innerHeight={vh} on:keydown={(e) => e.key === 'Escape' && !$yakuCard && picked && done()} />

{#if step === 'shoot'}
  <div class="shoot">
    {#if camera === 'on'}
      <!-- svelte-ignore a11y-media-has-caption -->
      <video bind:this={video} playsinline muted autoplay></video>
    {:else if camera === 'off'}
      <Landscape />
    {/if}
    <div class="over" class:flat class:turned style={turned ? `width:${vh}px;height:${vw}px` : ''}>
    {#if camera === 'on'}
      {#each ZONES as w}
        <div class="zone guide" style="left:{FRAME[w].x * 100}%;top:{FRAME[w].y * 100}%;width:{FRAME[w].w * 100}%;height:{FRAME[w].h * 100}%"><span class="zl">{w === 'hand' ? 'Hand' : 'Dora'}</span></div>
      {/each}
    {:else if camera === 'off'}
      <p class="nocam serif">No camera</p>
    {/if}
    {#if photo || rowsOf.hand.length}
      <button class="leave" aria-label="Back to the hand" on:click={() => (closeCamera(), (trouble = ''), (step = 'edit'))}>←</button>
    {:else}
      <a class="leave" href="./" aria-label="close" on:click={leave}>×</a>
    {/if}
    {#if trouble}<p class="trouble">{trouble}</p>{/if}
    <div class="bar">
      <label class="btn">Photo<input type="file" accept="image/*" on:change={choose} /></label>
      <button class="shutter" aria-label="Take the picture" disabled={camera !== 'on'} on:click={shoot}></button>
      <button class="btn" on:click={() => (closeCamera(), (photo = null), (photoUrl = ''), (trouble = ''), (again = null), (before = null), (step = 'edit'), (picked = { row: 'hand', id: null, at: rowsOf.hand.length }))}>By hand</button>
    </div>
    </div>
  </div>
{:else}
  <div class="page" class:sheeted={!!picked} bind:this={page}>
    <header>
      <h1 class="serif">Score a hand</h1>
      <button class="btn small" on:click={openCamera}>{photo ? 'Retake' : 'Camera'}</button>
      <a class="btn small" href="./" on:click={leave}>{at ? 'Cancel' : 'Close'}</a>
    </header>

    {#if photo}
      <div class="frame">
        <div class="shot" bind:this={shot} style="aspect-ratio:{photo.width}/{photo.height};--ar:{photo.width / photo.height}">
          <img src={photoUrl} alt="Your tiles" draggable="false" />
          <svg viewBox="0 0 {photo.width} {photo.height}" aria-hidden="true">
            {#each [...seen.hand, ...seen.dora] as t}<polygon points={outline(t.quad)} class:unsure={t.sure < 0.7} />{/each}
          </svg>
          {#each ZONES as w}
            <!-- svelte-ignore a11y-no-noninteractive-tabindex -->
            <div
              class="zone live"
              class:busy={reading > 0}
              role="group"
              aria-label="{w} zone"
              tabindex="0"
              style="left:{zones[w].x * 100}%;top:{zones[w].y * 100}%;width:{zones[w].w * 100}%;height:{zones[w].h * 100}%"
              on:pointerdown={(e) => grab(e, w, false)}
              on:pointermove={move}
              on:pointerup={drop}
              on:pointercancel={drop}
              on:keydown={(e) => nudge(e, w)}
            >
              <span class="zl tab" on:pointerdown={(e) => grab(e, w, false, true)} on:pointermove={move} on:pointerup={drop} on:pointercancel={drop}>{w === 'hand' ? 'Hand' : 'Dora'}</span>
              <span class="grip" on:pointerdown={(e) => grab(e, w, true)} on:pointermove={move} on:pointerup={drop} on:pointercancel={drop}></span>
            </div>
          {/each}
        </div>
      </div>
    {/if}
    {#if trouble}<p class="trouble">{trouble} {#if again}<button class="btn small" on:click={() => again?.()}>Try again</button>{/if}</p>{/if}

    <section class="paper" inert={reading > 0} bind:clientWidth={width}>
      <h2>Hand {#if rowsOf.hand.length}<small class:off={short !== 0}>{rowsOf.hand.length}</small>{/if}{#if reading}<small class="wait">reading…</small>{:else if before && !drag}<button class="undo" on:click={undo}>Undo</button>{/if}</h2>
      <div class="tiles" data-row="hand">
        {#each parts as p (p.at)}
          <span class="part" class:call={p.call}>
            {#each p.tiles as t, i (t.id)}
              <span class="slot" class:side={t.side} class:on={picked?.id === t.id} class:unsure={t.sure < 0.7} class:win={hand.win === p.at + i && short === 0} style="--s:{size}px">
                <Tile kind={t.kind} red={t.red} back={t.back} {size} rotate={t.side ? 90 : 0} clickable on:click={() => select('hand', t)} />
              </span>
            {/each}
          </span>
        {/each}
        <button class="more" class:on={picked?.row === 'hand' && picked.id === null} aria-label="Add a tile" style="--s:{size}px" on:click={() => (picked = { row: 'hand', id: null, at: rowsOf.hand.length })}>+</button>
      </div>
      <div class="pair">
        {#each indicatorRows as r}
          <div>
            <h2>{r === 'dora' ? 'Dora indicators' : 'Ura'}</h2>
            <div class="tiles" data-row={r}>
              {#each rowsOf[r] as t (t.id)}
                <span class="slot" class:on={picked?.id === t.id} class:unsure={t.sure < 0.7} style="--s:{size}px"><Tile kind={t.kind} red={t.red} {size} plain clickable on:click={() => select(r, t)} /></span>
              {/each}
              {#if rowsOf[r].length < 5}<button class="more" class:on={picked?.row === r && picked.id === null} aria-label="Add a {r} indicator" style="--s:{size}px" on:click={() => (picked = { row: r, id: null, at: rowsOf[r].length })}>+</button>{/if}
            </div>
          </div>
        {/each}
      </div>
    </section>

    <section class="paper how">
      {#if !at}
      <div class="rrow">
        <span>Won by</span>
        <div class="seg">
          <button class:on={!s.tsumo} on:click={() => wonBy(false)}>Ron</button>
          <button class:on={s.tsumo} on:click={() => wonBy(true)}>Tsumo</button>
        </div>
      </div>
      <div class="rrow">
        <span>Seat</span>
        <div class="seg winds">{#each WINDS as w}<button class:on={s.seat === w} aria-label={windName(w)} on:click={() => (s.seat = w)}>{windKanji(w)}</button>{/each}</div>
      </div>
      <div class="rrow">
        <span>Round</span>
        <div class="seg winds">{#each WINDS as w}<button class:on={s.round === w} aria-label={windName(w)} on:click={() => (s.round = w)}>{windKanji(w)}</button>{/each}</div>
      </div>
      {/if}
      <div class="rrow">
        <span>Riichi</span>
        <div class="seg">
          {#each ['No', 'Yes', 'Double'] as n, i}<button class:on={riichi === i} disabled={!closed && i > 0} on:click={() => (s.riichi = i === 0 ? 0 : i === 1 ? 1 : 2)}>{n}</button>{/each}
        </div>
      </div>
      <div class="chips">
        {#if riichi}<button class:on={s.ippatsu} aria-pressed={s.ippatsu} on:click={() => toggle('ippatsu')}>Ippatsu</button>{/if}
        <button class:on={s.last} aria-pressed={s.last} on:click={() => toggle('last')}>{s.tsumo ? 'Haitei' : 'Houtei'}<small>{s.tsumo ? 'last draw' : 'last discard'}</small></button>
        {#if !s.tsumo || hasKan}<button class:on={s.kan} aria-pressed={s.kan} on:click={() => toggle('kan')}>{s.tsumo ? 'Rinshan' : 'Chankan'}<small>{s.tsumo ? 'after a kan' : 'robbing a kan'}</small></button>{/if}
        {#if s.tsumo && !hand.groups.length && !riichi}<button class:on={s.first} aria-pressed={s.first} on:click={() => (s.first = !s.first)}>{s.seat === 27 ? 'Tenhou' : 'Chiihou'}<small>first draw</small></button>{/if}
      </div>
      {#if !at}
      {#each COUNTERS as [label, k]}
        <div class="rrow">
          <span>{label}</span>
          <div class="step">
            <button aria-label="fewer {label}" disabled={!s[k]} on:click={() => (s[k] -= 1)}>−</button><b>{s[k]}</b><button aria-label="more {label}" on:click={() => (s[k] += 1)}>+</button>
          </div>
        </div>
      {/each}
      {/if}
    </section>

    {#if score}
      <section class="paper score">
        <ul>
          {#each score.yaku as y}
            <li>
              <button disabled={!YAKU_CARDS[y.name]} on:click={() => yakuCard.set(y.name)}>
                <b>{y.name}</b>{#if yakuEnglish(y.name)}<small>{yakuEnglish(y.name)}</small>{/if}
              </button>
              <span>{y.yakuman ? 'yakuman' : `${y.han} han`}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>

  {#if !picked}
    <div class="total paper" aria-live="polite">
      {#if score}
        <div>
          <span class="hf">{score.yakuman ? '' : `${score.han} han · ${score.fu} fu`}{#if score.limit}<em class="serif">{score.limit}</em>{/if}</span>
          <span class="pay">{pay}</span>
        </div>
        <strong class="serif">{score.points.toLocaleString()}</strong>
        {#if at}<button class="btn primary" disabled={reading > 0} on:click={() => dispatch('use', pack(rowsOf, winId, { ...s, riichi: at?.riichi ? s.riichi : riichi }))}>Use</button>{/if}
      {:else}
        <p class="why">{result.why}</p>
      {/if}
    </div>
  {:else}
    <div class="sheet paper" role="dialog" aria-label="Edit tiles" tabindex="-1" bind:this={sheet}>
      <div class="top">
        <b class="adding">{pickedTile ? '' : picked.row === 'hand' ? 'Add to the hand' : picked.row === 'dora' ? 'Add a dora indicator' : 'Add an ura indicator'}</b>
        <output class="live" class:serif={!!score}>{score ? score.points.toLocaleString() : result.why}</output>
        <button class="btn small done" on:click={done}>Done</button>
      </div>
      {#if pickedTile}
        <div class="acts" class:few={picked.row !== 'hand'}>
          {#if picked.row === 'hand'}
            <button class="btn small" on:click={() => edit((t) => ({ ...t, side: !t.side }))}>Rotate</button>
            <button class="btn small" on:click={() => edit((t) => ({ ...t, back: !t.back }))}>{pickedTile.back ? 'Face up' : 'Face down'}</button>
            <button class="btn small wide" disabled={!hand.closed.includes(pickedAt) && !pickedTile.side} class:lit={hand.win === pickedAt} on:click={() => (winId = pickedTile?.id ?? null)}>Winning tile</button>
          {/if}
          <button class="btn small" aria-label="Move left" disabled={pickedAt === 0} on:click={() => shift(-1)}>←</button>
          <button class="btn small" aria-label="Move right" disabled={pickedAt === rowsOf[picked.row].length - 1} on:click={() => shift(1)}>→</button>
          <button class="btn small" disabled={picked.row !== 'hand' && rowsOf[picked.row].length >= 5} on:click={() => picked && (picked = { row: picked.row, id: null, at: pickedAt + 1 })}>Insert</button>
          <button class="btn small del" on:click={remove}>Remove</button>
        </div>
      {/if}
      <TileKeys on:pick={pick} />
    </div>
  {/if}
{/if}

<style>
  /* ---- taking the picture ---- */
  .shoot {
    position: fixed;
    inset: 0;
    background: var(--sumi);
    overflow: hidden;
  }
  video {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .over {
    position: absolute;
    inset: 0;
  }
  .over.turned {
    inset: auto;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%) rotate(90deg);
  }
  .nocam {
    position: absolute;
    top: 38%;
    width: 100%;
    margin: 0;
    text-align: center;
    font-size: 24px;
    color: var(--washi);
  }
  .zone {
    position: absolute;
    border: 2px solid var(--washi);
    border-radius: 6px;
  }
  .zone.guide {
    box-shadow: 0 0 0 1px #0008, inset 0 0 0 1px #0008;
  }
  .zl {
    position: absolute;
    left: -2px;
    bottom: 100%;
    padding: 1px 8px;
    border-radius: 5px 5px 0 0;
    background: var(--washi);
    color: var(--sumi);
    font-size: 12px;
    font-weight: 700;
    line-height: 18px;
    pointer-events: none;
  }
  .leave {
    position: absolute;
    top: max(10px, env(safe-area-inset-top));
    right: 12px;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: #15130fb0;
    color: var(--washi);
    border: 0;
    font-size: 26px;
    line-height: 1;
    text-decoration: none;
  }
  .bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 16px 16px max(20px, env(safe-area-inset-bottom));
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    justify-items: center;
    background: #15130f99;
  }
  .bar .btn {
    background: var(--sumi);
    color: var(--washi);
    border-color: #f4ecdc55;
  }
  .btn input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  label.btn {
    position: relative;
    cursor: pointer;
  }
  label.btn:focus-within {
    outline: 2px solid var(--washi);
  }
  .shutter {
    width: 70px;
    height: 70px;
    border-radius: 50%;
    border: 4px solid var(--washi);
    background: var(--shu);
    box-shadow: inset 0 0 0 3px var(--sumi);
  }
  .shutter:disabled {
    background: transparent;
    opacity: 0.4;
  }
  .trouble {
    margin: 0;
    padding: 8px 12px;
    color: var(--bad);
    text-align: center;
    font-size: 14px;
  }
  .shoot .trouble {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 130px;
    background: var(--panel);
  }

  /* on its side: the buttons down the right */
  .flat .bar {
    left: auto;
    top: 0;
    width: 15%;
    padding: 60px 8px 12px;
    grid-template: 1fr auto 1fr / 1fr;
  }
  .flat .bar .btn {
    padding-inline: 10px;
    font-size: 14px;
  }
  .flat .leave {
    top: 10px;
    right: calc(7.5% - 22px);
    z-index: 1;
  }
  .shoot .flat .trouble {
    right: 15%;
    bottom: 0;
  }

  /* ---- the result ---- */
  .page {
    height: 100%;
    overflow-y: auto;
    padding: 10px 12px 96px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-width: 560px;
    margin: 0 auto;
  }
  .page > * {
    flex: none;
  }
  /* room to scroll the tiles clear of the sheet */
  .page.sheeted {
    padding-bottom: 330px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h1 {
    flex: 1;
    margin: 0;
    font-size: 22px;
    font-weight: 800;
  }
  .btn.small {
    padding: 7px 11px;
    font-size: 13px;
    border-radius: 8px;
    text-decoration: none;
    box-shadow: none;
  }
  .frame {
    display: grid;
    justify-content: center;
    padding-top: 2px;
  }
  .shot {
    position: relative;
    width: min(100vw - 24px, 536px, 38vh * var(--ar));
    touch-action: pan-y;
  }
  .shot img,
  .shot svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: 6px;
    user-select: none;
  }
  .shot svg {
    pointer-events: none;
  }
  polygon {
    fill: none;
    stroke: var(--good);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  polygon.unsure {
    stroke: var(--warn);
    stroke-dasharray: 3 2;
  }
  .zone.live {
    cursor: move;
    touch-action: pan-y;
    box-shadow: 0 0 0 1px #0007;
  }
  .zone.live .zl {
    font-size: 11px;
    line-height: 15px;
    padding: 0 6px;
  }
  .zl.tab {
    pointer-events: auto;
    touch-action: none;
  }
  /* room for a finger */
  .zl.tab::before {
    content: '';
    position: absolute;
    inset: -14px -14px -8px -8px;
  }
  .zone.busy {
    border-style: dashed;
  }
  .grip {
    position: absolute;
    right: -14px;
    bottom: -14px;
    width: 36px;
    height: 36px;
    cursor: nwse-resize;
    touch-action: none;
  }
  .grip::after {
    content: '';
    position: absolute;
    left: 6px;
    top: 6px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--washi);
    border: 2px solid var(--sumi);
  }
  section {
    border-radius: 12px;
    padding: 12px;
    box-shadow: none;
  }
  h2 {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: 700;
    color: var(--muted);
  }
  h2 small {
    margin-left: 6px;
    font-size: 13px;
    color: var(--text);
  }
  h2 small.off {
    color: var(--bad);
  }
  h2 .wait {
    font-weight: 500;
    color: var(--muted);
  }
  .undo {
    margin: -6px 0 -6px 8px;
    padding: 6px 8px;
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .tiles {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 9px 2px;
  }
  .part {
    display: contents;
  }
  .part.call {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    margin: 0 7px;
  }
  .slot {
    position: relative;
    display: grid;
    grid-template: 100% / 100%;
    place-items: center;
    width: var(--s);
    height: calc(var(--s) * 4 / 3);
    border-radius: 4px;
  }
  .slot.side {
    width: calc(var(--s) * 4 / 3);
    height: var(--s);
  }
  .slot.unsure {
    outline: 2px dashed var(--warn);
    outline-offset: 1px;
  }
  .slot.on {
    outline: 2.5px solid var(--accent);
    outline-offset: 1px;
    z-index: 1;
  }
  /* the winning tile: a vermilion rule under it */
  .slot.win::after {
    content: '';
    position: absolute;
    left: 12%;
    right: 12%;
    bottom: -6px;
    height: 3px;
    border-radius: 2px;
    background: var(--shu);
  }
  .more {
    width: var(--s);
    height: calc(var(--s) * 4 / 3);
    padding: 0;
    border: 1.5px dashed var(--line);
    border-radius: 5px;
    background: none;
    color: var(--muted);
    font-size: 20px;
  }
  .more.on {
    border: 2px solid var(--accent);
    color: var(--accent);
  }
  .pair {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 28px;
    margin-top: 16px;
  }
  .how {
    display: grid;
    gap: 9px;
  }
  .rrow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 14px;
  }
  .seg {
    display: flex;
    border: 1px solid var(--line);
    border-radius: 9px;
    overflow: hidden;
  }
  .seg button,
  .step button {
    min-width: 46px;
    min-height: 36px;
    padding: 0 12px;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 14px;
    font-weight: 600;
  }
  .seg button + button {
    border-left: 1px solid var(--line);
  }
  .seg button.on {
    background: var(--panel-2);
    color: var(--text);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .seg button:disabled {
    opacity: 0.4;
  }
  .winds button {
    font-family: var(--brush);
    font-size: 19px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }
  .chips button {
    min-height: 34px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 17px;
    background: none;
    color: var(--muted);
    font-size: 13px;
    font-weight: 600;
  }
  .chips small {
    margin-left: 6px;
    font-size: 12px;
    font-weight: 400;
  }
  .chips button.on {
    border-color: var(--accent);
    color: var(--text);
  }
  .step {
    display: flex;
    align-items: center;
    border: 1px solid var(--line);
    border-radius: 9px;
  }
  .step b {
    min-width: 22px;
    text-align: center;
  }
  .step button {
    font-size: 18px;
    color: var(--text);
  }
  .step button:disabled {
    opacity: 0.3;
  }
  .score ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .score li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    padding: 5px 0;
    border-bottom: 1px solid var(--line);
    font-size: 14px;
  }
  .score li button {
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    text-align: left;
  }
  .score li button:disabled {
    cursor: default;
  }
  .score li small {
    margin-left: 8px;
    color: var(--muted);
  }
  .score li > span {
    white-space: nowrap;
    color: var(--muted);
  }
  /* the answer, always in sight */
  .total {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 10;
    max-width: 560px;
    min-height: 66px;
    margin: 0 auto;
    padding: 10px 16px max(12px, env(safe-area-inset-bottom));
    border-radius: 14px 14px 0 0;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .hf,
  .pay {
    display: block;
    font-size: 14px;
  }
  .hf em {
    margin-left: 8px;
    font-style: normal;
    font-weight: 800;
    color: var(--accent);
  }
  .pay {
    color: var(--muted);
    font-size: 13px;
  }
  .total strong {
    font-size: 34px;
    font-weight: 800;
    color: var(--gold);
    line-height: 1.1;
  }
  .why {
    flex: 1;
    margin: 0;
    text-align: center;
    color: var(--muted);
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 20;
    max-width: 560px;
    margin: 0 auto;
    padding: 10px 12px max(14px, env(safe-area-inset-bottom));
    border-radius: 14px 14px 0 0;
  }
  .sheet:focus {
    outline: none;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    margin-bottom: 8px;
    white-space: nowrap;
  }
  .acts {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
    margin-bottom: 10px;
  }
  .acts .btn {
    padding: 7px 2px;
    white-space: nowrap;
  }
  .acts .wide {
    grid-column: span 2;
  }
  output.live {
    margin-left: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--muted);
    font-size: 13px;
  }
  output.live.serif {
    color: var(--gold);
    font-size: 18px;
    font-weight: 800;
  }
  .acts .lit {
    border-color: var(--accent);
  }
  .acts .del {
    color: var(--bad);
  }
  .adding {
    font-size: 14px;
  }

  /* ---- a phone on its side: the photo and tiles left, the answer or the sheet right ---- */
  @media (orientation: landscape) and (max-height: 500px) {
    .page,
    .page.sheeted {
      max-width: none;
      margin: 0 50% 0 0;
      padding: 10px 12px 16px max(12px, env(safe-area-inset-left));
    }
    .shot {
      width: min(50vw - 24px, 60vh * var(--ar));
    }
    .total,
    .sheet {
      left: 50%;
      top: 0;
      max-width: none;
      margin: 0;
      border-radius: 0;
      overflow-y: auto;
    }
    .total {
      flex-direction: column;
      justify-content: center;
      text-align: center;
    }
    .total .why {
      flex: none;
    }
  }
</style>
