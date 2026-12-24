// FEAT-61 — the character channel.
//
// DESIGN.md ratified the shape and it is deliberately small: **sequential cards, no dialogue
// options.** Dialogue in this game is RECEIVED, not negotiated — a guy with a van tells you how the
// job works and you listen. There is no branching, no reply, no affinity, and adding any of those is
// a design act that goes through the bible first, not a feature that creeps in through this file.
//
// Renderer-agnostic, the mission-panel/camp.js pattern: this module owns the queue and the
// once-per-run bookkeeping, main.js owns the DOM. It imports nothing.

/**
 * Card text may carry <span class="dlg-key">F</span> to color a control glyph. THE CLASS IS THE
 * WHOLE MECHANISM — there is no markup parser and there must never be one; cards are authored
 * constants in data/dialogue.js, never player input, so the renderer can set innerHTML directly.
 */
/**
 * FEAT-288 P8 (DEC-426 Q2, owner: "each subsequent message from the same person can just be a card that cycles, but when
 * one person finishes speaking, their card slides out of frame, and when the next person starts speaking, their card
 * slides into frame from the opposite side"). How the card on screen moves from `prev` to `next` (either may be null:
 * nothing up). Returns `{ out, in }`: the side
 * the old card leaves by (0 = it does not slide) and the side the new one enters from (0 = it does not): -1 left, +1 right.
 * The same speaker cycles in place. FEAT-305 (owner, 2026-11-19: "her card slides out left and his slides in from the right.
 * flip this"): every change of speaker runs one way, the old card out to the right and the new one in from the left.
 */
export function cardSlide (prev, next) {
    if (prev && next && prev.speaker === next.speaker) return { out: 0, in: 0 }
    return { out: prev ? 1 : 0, in: next ? -1 : 0 }
}

/** A card's words, markup stripped. */
const wordsOf = (card) => String(card?.text ?? '').replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ').split(/\s+/).filter(Boolean).length
/** FEAT-403 (DEC-775): how long a live card stays up, in seconds — read at the wheel, so slower than a parked read.
 *  [DEFAULT] 3 words a second plus 1 s, never under 3 s (the dive's "1 s per 12 words" was the word stream's pace, not a
 *  reading pace). Words are the text's, markup stripped. */
export const LIVE_WPS = 3, LIVE_MIN_S = 3
export const liveS = (card) => Math.max(LIVE_MIN_S, 1 + wordsOf(card) / LIVE_WPS)
/** The word stream's pace (dialogue-view.js), and how long a card takes to stand there whole, a speaker's slide included. */
export const DLG_WORD_MS = 80   // [DEFAULT] ~12 words a second
export const shownS = (card) => 0.4 + wordsOf(card) * DLG_WORD_MS / 1000

/**
 * A card whose whole text is one `<word>` (authored HTML-escaped, `&lt;click&gt;`: DEC-354's hang-up, data/dialogue.js
 * PHONE) is a sound cue, not a spoken line: returns the word, else null. The view draws it as a stage direction
 * (italic, no speaker); the card keeps its speaker and its `call` mark, so the slide and the sound are unchanged.
 */
export function soundCue (text) {
    return /^\s*(?:<|&lt;)([a-z][a-z -]*)(?:>|&gt;)\s*$/i.exec(text ?? '')?.[1] ?? null
}

export class DialogueSystem {
    /** `phone` (DEC-354): `{ ring, click }`, the two framing cards' words (data/dialogue.js PHONE); see _frame. */
    constructor (phone = null) {
        this._phone = phone
        this.covered = () => false   // main.js: an offer or a result card is up (see waits)
        this._queue = []
        this._i = 0
        this._onDone = null
        // RUN-LAYER (SM-INV-12). A new run hears every briefing again, exactly like it re-earns the
        // route tier and the wallet — a run is a fresh start for the character, not just the truck.
        // Cleared by start(), the same shape EconomySystem.start() uses.
        this._seen = new Set()
    }

    /** Begin a story run: nothing seen, nothing playing. Called beside economySystem.start(). */
    start () {
        this._seen.clear()
        this.abort()
    }

    /** FEAT-42: the keys heard this run, for the run save — and back, so a resume replays none of them. A lesson still
     *  waiting for its action (`until`) is not heard yet: left out, so a resume teaches it again instead of losing the card
     *  that says (and, in the tutorial, unlocks) what to do. */
    seen () { const open = this._queue.slice(this._i).some(c => c.until) ? this._key : null; return [...this._seen].filter(k => k !== open) }
    restoreSeen (keys) { for (const k of keys) this._seen.add(k) }
    /** Mark `key` heard now, the latest of them: seen() lists them oldest first. */
    hear (key) { this._seen.delete(key); this._seen.add(key) }
    /** Has `key` played this run? (FEAT-147: whether the run opened on the firing.) */
    has (key) { return this._seen.has(key) }

    /** True while a card is on screen. main.js gates the advance key and the HUD on this. */
    get active () { return this._i < this._queue.length }

    /**
     * DEC-359: a card that tells the player to DO something carries `until: '<name>'` (main.js _UNTIL). It holds neither the
     * sim nor the keys: the player plays on under it, and it clears the moment the action is done (main.js
     * _untilTick), never on a click-through. `holding` is "a card is up that freezes the game and eats the press".
     */
    get holding () { return this.active && !this._queue[this._i].until && !this._queue[this._i].live }

    /** FEAT-400: a call (and any card read while driving) never lies over an open offer or result card: it waits until that closes. */
    waits (card) { return !!(card?.live || card?.phone) && !card.until && this.covered() }
    /** The card up is one of those: main.js draws nothing and gives it no key. Live only: a card that holds the sim cannot be covered. */
    get waiting () { const c = this.current(); return !!c?.live && this.waits(c) }

    /**
     * FEAT-403 (DEC-775): a `live: true` card is read while driving — it holds neither the sim nor the keys (like `until`)
     * and turns by itself once its reading time (liveS) has run on `nowS`, a clock that stops when the sim is held but
     * not under the pause menu (main.js _cardS, BUG-342). Call on the HUD poll; true when it turned a card. No advance key: whether to add one is open.
     */
    tickLive (nowS) {
        const c = this.current()
        if (!c?.live) { this._liveQ = null; return false }
        if (this.waiting) {   // back with the card it was cut off in, from its start; one that stood there whole is not said again: the next card then. A phone still rings; a hang-up alone has nothing to come back for
            const whole = this._liveQ === this._queue && this._liveI === this._i && c.call !== 'ring' && nowS - this._liveT0 >= shownS(c)
            this._liveQ = null
            if (c.call === 'click' || (whole && (this._queue[this._i + 1]?.live ?? true))) this.advance()
            return false
        }
        if (this._liveQ !== this._queue || this._liveI !== this._i) { this._liveQ = this._queue; this._liveI = this._i; this._liveT0 = nowS }
        if (nowS - this._liveT0 < liveS(c)) return false
        this.advance()
        return true
    }

    /** The card to draw, or null. `{ speaker, text }` — text is trusted authored markup. */
    current () { return this.active ? this._queue[this._i] : null }

    /** 1-based position and length, for a "2 / 2" affordance. Null when nothing is playing. */
    progress () { return this.active ? { n: this._i + 1, of: this._queue.length } : null }

    /**
     * Queue a sequence and run it, unless `key` has already played this run.
     *
     * The seen-gate is the tutorial rule (owner): the second paper route must not re-explain the
     * throw. `onDone` fires either way — immediately when suppressed — because callers use it as
     * "the briefing is over, start the mission" and a skipped briefing still has to start it.
     *
     * A `key` of null always plays and is never recorded (one-off lines).
     */
    play (key, cards, onDone = null) {
        if (key !== null && this._seen.has(key)) { onDone?.(); return false }
        if (key !== null) this._seen.add(key)
        if (!cards?.length) { onDone?.(); return false }
        this.onPlay?.()   // FEAT-395: the first-time hints' hook (main.js)
        this._queue = this._frame(cards)
        this._key = key
        this._i = 0
        this._onDone = onDone
        return true
    }

    /**
     * DEC-354 (owner, 2026-11-16): a phone call is framed — "a card that just says phone and then ring ring ring", and
     * "every dialogue that ends with the character on the phone should end with <click>". A card said over the phone
     * carries `phone: true`; each run of them gets the ring card before it, unless its first card is `answered: true`
     * (the call was already going), and a click card in the caller's name after it, unless its last card is
     * `holds: true` (the caller stays on the line into a later script). Built here once, never typed per script.
     * DEC-835: round a card that waits for a press the two are sounds alone (`rings` / `hangs` on her own cards,
     * dialogue-view.js plays them): a card of its own cost a press and said nothing.
     */
    _frame (cards) {
        if (!this._phone || !cards.some(c => c.phone)) return cards
        const out = []
        const same = (a, b) => a?.phone && b?.phone && a.speaker === b.speaker   // FEAT-403 (DEC-805): a new caller is a new call
        cards.forEach((c, i) => {
            const rings = c.phone && !same(cards[i - 1], c) && !c.answered, hangs = c.phone && !same(c, cards[i + 1]) && !c.holds
            if (!c.live) { out.push(rings || hangs ? { ...c, rings, hangs } : c); return }
            if (rings) out.push({ ...this._phone.ring, call: 'ring', live: true })   // FEAT-403: a live call's ring and click are live too
            out.push(c)
            if (hangs) out.push({ speaker: c.speaker, text: this._phone.click, call: 'click', live: true })
        })
        return out
    }

    /** DEC-821: seconds a call of live cards runs, its ring and click included. */
    runS (cards) { return this._frame(cards).reduce((s, c) => s + liveS(c), 0) }

    /**
     * Advance one card; fire onDone after the last. This is the ONLY way a sequence ends normally —
     * press-any-key, per the brief.
     */
    advance () {
        if (!this.active) return
        this._i++
        if (!this.active) {
            const done = this._onDone
            this._queue = []; this._i = 0; this._onDone = null
            done?.()          // last, so a callback that starts another sequence isn't clobbered
        }
    }

    /** FEAT-424: `card` first, then the sequence goes on from the card that was up. */
    cutIn (card) { this._queue = [...this._queue.slice(0, this._i), card, ...this._queue.slice(this._i)] }
    /** FEAT-424: drop the sequence as if it had never been heard, so its cue plays it again from the start. */
    putBack () { this._seen.delete(this._key); this.abort() }
    /** The key of the sequence playing, or null. */
    get key () { return this.active ? this._key : null }

    /**
     * Drop the sequence WITHOUT firing onDone — leaving story mode, not finishing a briefing.
     * The seen-flag stays set: you were shown the cards, and re-entering shouldn't replay them.
     */
    abort () {
        this._queue = []; this._i = 0; this._onDone = null
    }
}
