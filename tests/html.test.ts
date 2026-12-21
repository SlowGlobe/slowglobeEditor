// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  cleanHref,
  isEmptyHtml,
  mergeHtml,
  plainText,
  sanitizeHtml,
  splitHtmlAtBlock
} from '../src/core/html'

const GOOGLE_DOCS = `<meta charset='utf-8'><meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234"><p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;font-weight:400;">Hello </span><span style="font-size:11pt;font-weight:700;">bold</span><span style="font-style:italic;font-weight:400;"> ital</span> <a href="https://www.google.com/url?q=https://example.com/&amp;sa=D&amp;source=editors"><span style="text-decoration:underline;">link</span></a></p><br /><p dir="ltr"><span style="font-weight:400">Second &amp; last</span></p><p dir="ltr"><span> </span></p></b>`

describe('sanitizeHtml', () => {
  it('cleans a Google Docs paste', () => {
    expect(sanitizeHtml(GOOGLE_DOCS)).toBe(
      '<p>Hello <strong>bold</strong><em> ital</em> <a href="https://example.com/">link</a></p>\n<p>Second &amp; last</p>'
    )
  })

  it('maps bold/italic styles on spans, headings and divs', () => {
    expect(
      sanitizeHtml(
        '<h2>Title</h2><div>plain</div><span style="font-weight:bold;font-style:italic">x</span>'
      )
    ).toBe('<p><strong>Title</strong></p>\n<p>plain</p>\n<p><strong><em>x</em></strong></p>')
  })

  it('keeps lists, quotes and line breaks, drops everything else', () => {
    expect(
      sanitizeHtml(
        '<ul><li><p>one</p></li><li>two<br>lines</li></ul><blockquote><p>q</p></blockquote><script>alert(1)</script><img src=x onerror=alert(1)><table><tr><td>cell</td></tr></table>'
      )
    ).toBe(
      '<ul><li>one</li><li>two<br>lines</li></ul>\n<blockquote><p>q</p></blockquote>\n<p>cell</p>'
    )
  })

  it('wraps loose text and removes empty paragraphs', () => {
    expect(sanitizeHtml('just text<p></p><p><br></p>')).toBe('<p>just text</p>')
    expect(sanitizeHtml('')).toBe('')
  })

  it('strips attributes and unsafe links', () => {
    const out = sanitizeHtml(
      '<p class="x" style="color:red" onclick="bad()"><a href="javascript:alert(1)">x</a> <a href="https://a.b/?q=1&x=2" target="_blank">y</a></p>'
    )
    expect(out).toBe('<p>x <a href="https://a.b/?q=1&amp;x=2">y</a></p>')
  })

  it('does not nest or repeat emphasis', () => {
    expect(sanitizeHtml('<p><b>a</b><b>b</b> <strong><b>c</b></strong></p>')).toBe(
      '<p><strong>ab</strong> <strong>c</strong></p>'
    )
  })

  it('is idempotent', () => {
    const once = sanitizeHtml(GOOGLE_DOCS)
    expect(sanitizeHtml(once)).toBe(once)
  })
})

describe('cleanHref', () => {
  it('unwraps Google redirects and rejects odd schemes', () => {
    expect(cleanHref('https://www.google.com/url?q=https://x.org/a&sa=D')).toBe('https://x.org/a')
    expect(cleanHref('mailto:a@b.c')).toBe('mailto:a@b.c')
    expect(cleanHref('data:text/html,hi')).toBeUndefined()
  })
})

describe('split and merge', () => {
  const html = '<p>one</p>\n<p>two</p>\n<ul><li>x</li></ul>'
  it('splits between top-level blocks', () => {
    expect(splitHtmlAtBlock(html, 1)).toEqual(['<p>one</p>', '<p>two</p>\n<ul><li>x</li></ul>'])
    expect(splitHtmlAtBlock(html, 0)[0]).toBe('')
    expect(splitHtmlAtBlock(html, 9)[1]).toBe('')
  })
  it('merging what was split gives the original back', () => {
    const [a, b] = splitHtmlAtBlock(html, 2)
    expect(mergeHtml(a, b)).toBe(html)
  })
  it('detects empty content and extracts plain text', () => {
    expect(isEmptyHtml('')).toBe(true)
    expect(isEmptyHtml('<p>a</p>')).toBe(false)
    expect(plainText('<p>a <em>b</em></p>')).toBe('a b')
  })
})
