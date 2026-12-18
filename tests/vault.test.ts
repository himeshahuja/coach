import { describe, expect, it } from 'vitest';
import { deriveKey, open, saltOf, seal, sealWithKey } from '../src/vault/crypto';

describe('sealed vault', () => {
  it('opens with the passphrase it was sealed with', async () => {
    const box = await seal('correct horse', { problems: ['a', 'b'], note: 'héllo ✓' }, 1000);
    const key = await deriveKey('correct horse', saltOf(box), box.kdf.iterations);
    expect(await open(key, box)).toEqual({ problems: ['a', 'b'], note: 'héllo ✓' });
  });

  it('refuses a wrong passphrase', async () => {
    const box = await seal('correct horse', 'secret', 1000);
    const key = await deriveKey('wrong horse', saltOf(box), box.kdf.iterations);
    await expect(open(key, box)).rejects.toThrow();
  });

  it('seals a second value under the same key, as the GitHub token is', async () => {
    const box = await seal('pw', 'bundle', 1000);
    const key = await deriveKey('pw', saltOf(box), 1000);
    const token = await sealWithKey(key, saltOf(box), 1000, 'github_pat_x');
    expect(token.kdf).toEqual(box.kdf);
    expect(token.iv).not.toBe(box.iv);
    expect(await open(key, token)).toBe('github_pat_x');
  });

  it('never leaves the plaintext in the box', async () => {
    const box = await seal('pw', 'class LRUCache', 1000);
    expect(JSON.stringify(box)).not.toContain('LRUCache');
  });
});
