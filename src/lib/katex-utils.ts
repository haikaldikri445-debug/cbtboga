import katex from 'katex';

export interface MathSegment {
  type: 'text' | 'inline' | 'display';
  content: string;
}

/**
 * Splits prose containing $$...$$ (display) or $...$ (inline) LaTeX expressions
 * into safe typed segments without using raw HTML on untrusted prose.
 */
export function parseMathSegments(input: string): MathSegment[] {
  if (!input) return [];
  const segments: MathSegment[] = [];
  // Match $$...$$ first, then $...$ (non-greedy, avoiding escaped \$)
  const regex = /\$\$([\s\S]+?)\$\$|\$((?:\\.|[^$\\])+?)\$/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        content: input.slice(lastIndex, match.index),
      });
    }
    if (match[1] !== undefined) {
      segments.push({
        type: 'display',
        content: match[1].trim(),
      });
    } else if (match[2] !== undefined) {
      segments.push({
        type: 'inline',
        content: match[2].trim(),
      });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({
      type: 'text',
      content: input.slice(lastIndex),
    });
  }

  return segments;
}

/**
 * Renders a LaTeX expression safely with KaTeX (strictly trust: false).
 */
export function renderKatexToString(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      output: 'htmlAndMathml',
    });
  } catch {
    return latex;
  }
}
