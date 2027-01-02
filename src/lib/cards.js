import { randomInt, shuffle } from "./random.js";
import { buildPlayingDeck, buildTarotDeck } from "./decks.js";

export const REVERSED_CHANCE_PERCENT = 50;
// Each deck's card shape, width over height.
export const CARD_ASPECTS = { playing: 5 / 7, tarot: 7 / 12 };

function newPile(name, cards) {
  return { name, drawPile: shuffle(cards), drawn: [], discard: [] };
}

// `deckCount` decks of one kind, shuffled together. Only playing cards have jokers, and only tarot can be split
// into a pile for each arcana.
export function createStack(type, deckCount, includeJokers, splitArcana) {
  const isTarot = type === "tarot";
  const buildDeck = isTarot ? buildTarotDeck : () => buildPlayingDeck(includeJokers);
  const cards = Array.from({ length: deckCount }, buildDeck).flat();
  let piles;
  if (isTarot && splitArcana) {
    piles = [
      newPile("Major Arcana", cards.filter((card) => card.arcana === "major")),
      newPile("Minor Arcana", cards.filter((card) => card.arcana === "minor")),
    ];
  } else {
    piles = [newPile(isTarot ? "Tarot" : "Playing Cards", cards)];
  }
  return { type, deckCount, piles };
}

export function drawCard(pile, canReverse) {
  const card = pile.drawPile[pile.drawPile.length - 1];
  const reversed = canReverse && randomInt(100) < REVERSED_CHANCE_PERCENT;
  return {
    ...pile,
    drawPile: pile.drawPile.slice(0, -1),
    drawn: [...pile.drawn, { card, reversed }],
  };
}

export function shufflePile(pile) {
  return { ...pile, drawPile: shuffle([...pile.drawPile]) };
}

export function discardDrawn(pile) {
  return {
    ...pile,
    drawn: [],
    discard: [...pile.discard, ...pile.drawn.map((entry) => entry.card)],
  };
}

export function shuffleDiscardIn(pile) {
  return {
    ...pile,
    drawPile: shuffle([...pile.drawPile, ...pile.discard]),
    discard: [],
  };
}
