import { describe, expect, it } from 'vitest';
import { formatPaiseForInput, formatPaiseToRupees, parseRupeesToPaise } from '../src/lib/money';

describe('money utilities (exact BigInt/string arithmetic)', () => {
  describe('parseRupeesToPaise', () => {
    it('parses valid INR strings into exact integer paise', () => {
      expect(parseRupeesToPaise('0')).toBe(0);
      expect(parseRupeesToPaise('0.00')).toBe(0);
      expect(parseRupeesToPaise('0.01')).toBe(1);
      expect(parseRupeesToPaise('0.1')).toBe(10);
      expect(parseRupeesToPaise('1.50')).toBe(150);
      expect(parseRupeesToPaise('19.99')).toBe(1999);
      expect(parseRupeesToPaise('1,23,456.78')).toBe(12345678);
      expect(parseRupeesToPaise(' 5000.05 ')).toBe(500005);
      expect(parseRupeesToPaise('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);
    });

    it('rejects negative, >2 decimals, malformed, and overflow inputs', () => {
      expect(parseRupeesToPaise('')).toBeNull();
      expect(parseRupeesToPaise('   ')).toBeNull();
      expect(parseRupeesToPaise('-10')).toBeNull();
      expect(parseRupeesToPaise('-0.01')).toBeNull();
      expect(parseRupeesToPaise('1.234')).toBeNull();
      expect(parseRupeesToPaise('12.')).toBeNull();
      expect(parseRupeesToPaise('.50')).toBeNull();
      expect(parseRupeesToPaise('abc')).toBeNull();
      expect(parseRupeesToPaise('₹100')).toBeNull();
      expect(parseRupeesToPaise('1e5')).toBeNull();
      expect(parseRupeesToPaise('90071992547409.92')).toBeNull();
    });
  });

  describe('formatPaiseToRupees', () => {
    it('formats exact INR strings with Indian grouping', () => {
      expect(formatPaiseToRupees(0)).toBe('₹0.00');
      expect(formatPaiseToRupees(1)).toBe('₹0.01');
      expect(formatPaiseToRupees(150)).toBe('₹1.50');
      expect(formatPaiseToRupees(99900)).toBe('₹999.00');
      expect(formatPaiseToRupees(100000)).toBe('₹1,000.00');
      expect(formatPaiseToRupees(12345678)).toBe('₹1,23,456.78');
      expect(formatPaiseToRupees(-12345678)).toBe('-₹1,23,456.78');
      expect(formatPaiseToRupees(12345678, 'hi')).toBe('₹1,23,456.78');
      expect(formatPaiseToRupees(12345678, 'en', { includeSymbol: false })).toBe('1,23,456.78');
    });

    it('rejects non-safe integers', () => {
      expect(() => formatPaiseToRupees(12.5)).toThrow(RangeError);
    });
  });

  describe('formatPaiseForInput', () => {
    it('formats non-negative paise as plain ungrouped decimal strings', () => {
      expect(formatPaiseForInput(0)).toBe('0.00');
      expect(formatPaiseForInput(1)).toBe('0.01');
      expect(formatPaiseForInput(150050)).toBe('1500.50');
      expect(formatPaiseForInput(12345678)).toBe('123456.78');
      expect(formatPaiseForInput(-100)).toBe('');
    });
  });
});
