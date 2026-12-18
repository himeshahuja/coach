// Just enough Markdown for problem statements and coaching replies: headings,
// paragraphs, lists (one level of nesting), code fences, inline code, bold and
// italics. With { lineLinks: true }, "line N" becomes a link into the editor.
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]);

export function markdown(src: string, { lineLinks = false } = {}): string {
  // Code spans become placeholders first, so **bold `code` text** still pairs up.
  const inline = (text: string) => {
    const codes: string[] = [];
    let html = esc(text.replace(/`([^`]+)`/g, (_m, c: string) => `\u0000${codes.push(c) - 1}\u0000`))
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>');
    if (lineLinks) html = html.replace(/\b(lines?) (\d+)/gi, (_m, w: string, n: string) => `<a data-line="${n}">${w} ${n}</a>`);
    return html.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => `<code>${esc(codes[Number(i)])}</code>`);
  };

  interface Line { depth: number; ordered: boolean; text: string }
  const list = (lines: Line[]) => {
    // lines: [{ depth, ordered, text }]
    let html = '';
    const stack: string[] = [];
    for (const l of lines) {
      while (stack.length > l.depth + 1) html += `</li></${stack.pop()}>`;
      if (stack.length === l.depth + 1) html += '</li>';
      else while (stack.length < l.depth + 1) { const tag = l.ordered ? 'ol' : 'ul'; stack.push(tag); html += `<${tag}>`; }
      html += `<li>${l.text.split('\n').map(inline).join('<br>')}`;
    }
    while (stack.length) html += `</li></${stack.pop()}>`;
    return html;
  };

  return src.split(/(^```[^\n]*\n[\s\S]*?(?:^```\s*$|(?![\s\S])))/m).map((block) => {
    if (block.startsWith('```')) {
      const code = block.replace(/^```[^\n]*\n/, '').replace(/\n?```\s*$/, '');
      return `<pre><code>${esc(code)}</code></pre>`;
    }
    return block.split(/\n{2,}/).map((para) => {
      const lines = para.split('\n').filter((l) => l.trim());
      if (!lines.length) return '';
      const h = lines[0].match(/^(#{1,4})\s+(.*)/);
      if (h && lines.length === 1) {
        const level = Math.min(h[1].length + 1, 5); // # -> h2: the page's h1 is the title
        return `<h${level}>${inline(h[2])}</h${level}>`;
      }
      const items = lines.map((l) => l.match(/^(\s*)([-*]|\d+\.)\s+(.*)/));
      // A list may follow a line of text with no blank line between ("Plan for:\n- a\n- b").
      const start = items.findIndex((m) => m);
      const isList = start >= 0 && items.every((m, i) => i < start || m || /^\s{2,}/.test(lines[i]));
      const text = isList ? lines.slice(0, start) : lines;
      let html = text.length ? `<p>${text.map(inline).join('<br>')}</p>` : '';
      if (isList) {
        const parsed: Line[] = [];
        lines.slice(start).forEach((l, i) => {
          const m = items[start + i];
          if (m) parsed.push({ depth: m[1].length >= 2 ? 1 : 0, ordered: /\d/.test(m[2]), text: m[3] });
          // "Assumed by the tests:" under a question gets its own line; other wrapped lines join.
          else parsed[parsed.length - 1].text += (/^Assumed by the tests:/.test(l.trim()) ? '\n' : ' ') + l.trim();
        });
        html += list(parsed);
      }
      return html;
    }).join('');
  }).join('');
}
