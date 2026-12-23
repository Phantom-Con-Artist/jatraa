import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ms, parseTime, shortAddress, shortName } from '../src/app/ui/format.ts';

test('times are read and written the way people do', () => {
  assert.deepEqual(['895.123', '1.2s', ' 895 ms', '895123us', 'soon', '1.2.3'].map(parseTime), [895_123, 1_200_000, 895_000, 895_123, null, null]);
  assert.deepEqual([ms(0), ms(16_667), ms(1_500_000)], ['0', '16.667', '1500']);
});

test('long names keep the part that tells them apart', () => {
  assert.equal(shortName('#bars > div:nth-of-type(2)'), '#bars div 2');
  assert.equal(shortName('#a > ul > li:nth-of-type(3)'), '#a … li 3');
  assert.equal(shortAddress('https://example.com/'), 'https://example.com');
  assert.equal(shortAddress('file:///home/me/page.html'), '/home/me/page.html');
  assert.equal(shortAddress(`file:///home/me/${'deep/'.repeat(20)}site/page.html`, 30), '…/deep/deep/site/page.html');
});
