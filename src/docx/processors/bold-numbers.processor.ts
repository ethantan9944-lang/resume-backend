function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Matches ONLY resume metrics:
 *   30%
 *   1.5x
 *   2x
 *   99.9%
 *
 * Does NOT match years, phone numbers, versions, etc.
 */
const METRIC_REGEX = /\d+(\.\d+)?(%|x)/gi;

export function splitRunBoldNumbers(run: any): any[] {
  const textNode = run["w:t"]?.[0];
  const text =
    typeof textNode === "string" ? textNode : textNode?._;

  if (!text) return [run];

  // Fast exit if no metric exists
  if (!METRIC_REGEX.test(text)) return [run];

  METRIC_REGEX.lastIndex = 0; // reset regex

  const baseRunProps = deepClone(run["w:rPr"] || [{}]);
  const result: any[] = [];

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = METRIC_REGEX.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;

    // ---- Text BEFORE metric (preserve spaces) ----
    if (start > lastIndex) {
      result.push({
        "w:rPr": deepClone(baseRunProps),
        "w:t": [{ _: text.slice(lastIndex, start) }],
      });
    }

    // Check the next character after the metric
    const nextChar = text[end];
    const trailingSpace = nextChar === "." ? "" : "\u00A0";

    // ---- Metric token (bold only the number + %/x, preserve surrounding spaces) ----
    const metric = match[0];
    result.push({
      "w:rPr": (() => {
        const rPr = deepClone(baseRunProps);
        rPr[0]["w:b"] = [{}];
        return rPr;
      })(),
      "w:t": [{ _: `\u00A0${metric}${trailingSpace}` }],
    });

    lastIndex = end;
  }

  // ---- Text AFTER last metric ----
  if (lastIndex < text.length) {
    result.push({
      "w:rPr": deepClone(baseRunProps),
      "w:t": [{ _: text.slice(lastIndex) }],
    });
  }

  return result;
}
