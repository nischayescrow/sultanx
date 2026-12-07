import { CHAT_FILTER_DEFAULTS } from '@/modules/config/keys/chat-filter.schema';
import { chatWordFilter } from './chat-filter';

describe('chat filter (Chat System R9)', () => {
  const filter = chatWordFilter(CHAT_FILTER_DEFAULTS);
  const isBlockedWord = (word: string) => filter.isBlockedWord(word);
  const hasBlockedWord = (text: string) => filter.hasBlockedWord(text);
  const filterChatText = (text: string) => filter.filterChatText(text);

  it.each([
    'fuck',
    'FUCK',
    'fuuuuck',
    'sh1t',
    '$hit',
    'bullshit',
    'motherfucker',
    'a$$',
    'b1tch',
  ])('blocks the English word %s', (word) => {
    expect(isBlockedWord(word)).toBe(true);
  });

  it.each(['class', 'assess', 'as', 'Niger', 'cocktail', 'Dickens', 'hello'])(
    'keeps the clean word %s',
    (word) => {
      expect(isBlockedWord(word)).toBe(false);
    },
  );

  it.each(['كس', 'وكس', 'شرموطة', 'يا شرموط', 'منيوك', 'قحبة'])(
    'blocks the Arabic text %s',
    (text) => {
      expect(hasBlockedWord(text)).toBe(true);
    },
  );

  it.each(['مرحبا', 'كسب', 'السلام عليكم'])(
    'keeps the clean Arabic text %s',
    (text) => {
      expect(hasBlockedWord(text)).toBe(false);
    },
  );

  it('catches a word spelled out letter by letter', () => {
    expect(hasBlockedWord('f u c k off')).toBe(true);
    expect(hasBlockedWord('s.h.i.t')).toBe(true);
  });

  it.each([
    ['zero-width space', 'fu​ck'],
    ['zero-width joiner', 'sh‍it'],
    ['zero-width non-joiner (Arabic)', 'ك‌س'],
    ['BOM', 'b﻿itch'],
    ['soft hyphen', 'sh­it'],
    ['right-to-left mark', 'شرمو‏طة'],
  ])('a %s inside a word does not hide it', (_label, text) => {
    expect(hasBlockedWord(text)).toBe(true);
  });

  it('masks the hidden character with the word', () => {
    expect(filterChatText('gg fu​ck off')).toEqual({
      text: 'gg ***** off',
      masked: true,
    });
  });

  it.each(['ك س', 'ز ب', 'ك.س', 'ز-ب'])(
    'catches the 2-letter Arabic word spelled apart: %s',
    (text) => {
      expect(hasBlockedWord(text)).toBe(true);
    },
  );

  it.each(['a s', 'و ب', 'i u', 'و لا', 'ب ك'])(
    'keeps 2 spaced letters that are not a blocked word: %s',
    (text) => {
      expect(hasBlockedWord(text)).toBe(false);
    },
  );

  it('masks each letter of a blocked word and keeps the rest', () => {
    expect(filterChatText('gg you shit driver')).toEqual({
      text: 'gg you **** driver',
      masked: true,
    });
  });

  it('leaves clean text untouched', () => {
    expect(filterChatText('Nice drift, Captain!')).toEqual({
      text: 'Nice drift, Captain!',
      masked: false,
    });
  });

  it('uses the word lists it is given', () => {
    const custom = chatWordFilter({
      exact: ['drift'],
      contains: ['royal'],
      no_merge: [],
    });
    expect(custom.isBlockedWord('Drift')).toBe(true);
    expect(custom.isBlockedWord('drifter')).toBe(false);
    expect(custom.isBlockedWord('Royals')).toBe(true);
    expect(custom.isBlockedWord('shit')).toBe(false);
  });

  it('skips a word that normalises to too few letters', () => {
    // Tatweel only: an empty root would sit inside every word.
    const custom = chatWordFilter({
      exact: ['ــ'],
      contains: ['ـــ'],
      no_merge: [],
    });
    expect(custom.isBlockedWord('hello')).toBe(false);
    expect(custom.hasBlockedWord('مرحبا')).toBe(false);
  });

  it('builds the filter once per payload', () => {
    expect(chatWordFilter(CHAT_FILTER_DEFAULTS)).toBe(filter);
  });
});
