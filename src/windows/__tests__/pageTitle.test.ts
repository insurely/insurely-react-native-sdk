// Copyright © 2026 Insurely AB. All rights reserved.

import { describe, expect, it } from '@jest/globals';

import { hostOf, pageTitle } from '../pageTitle';

describe('pageTitle', () => {
  it("is the page's own title", () => {
    expect(
      pageTitle(
        ' Connect to Demo Bank ',
        'https://blocks.insurely.com/psd2/consent?authorization=1'
      )
    ).toBe('Connect to Demo Bank');
  });

  it('is nothing for a page without a title', () => {
    // A WebView reports such a page's address as its title, with or without
    // the scheme, or reports nothing
    const url = 'https://bank.example/login?session=1';

    expect(pageTitle(url, url)).toBeNull();
    expect(pageTitle('bank.example/login?session=1', url)).toBeNull();
    expect(
      pageTitle('https://bank.example/', 'https://bank.example')
    ).toBeNull();
    expect(pageTitle('', url)).toBeNull();
    expect(pageTitle(undefined, url)).toBeNull();
    expect(pageTitle('about:blank', 'about:blank')).toBeNull();
  });
});

describe('hostOf', () => {
  it('is the host of a web address, and nothing for any other', () => {
    expect(hostOf('https://Bank.Example/login')).toBe('bank.example');
    expect(hostOf('about:blank')).toBe('');
    expect(hostOf(undefined)).toBe('');
  });
});
