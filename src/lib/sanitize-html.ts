import sanitizeHtml from "sanitize-html";

// ============================================================
// RICH TEXT SANITISING (server only)
// ============================================================
// Product descriptions and blog posts are stored as HTML and rendered with
// dangerouslySetInnerHTML. Whatever is stored must therefore be reduced to
// harmless formatting before it reaches a browser: no <script>, no event
// handlers (onerror, onclick, ...), no javascript: links, no inline styles,
// no iframes or forms.
//
// It is applied twice on purpose:
//   - when rich text is saved (admin product API), so the database stays clean;
//   - when it is sent to a browser (product page, product API, blog page),
//     because rows written before this existed, or written straight into the
//     database, never went through the first step.
//
// Keep this module out of client components: it is meant to run on the server.
const options: sanitizeHtml.IOptions = {
  allowedTags: [
    "p", "br", "hr", "span", "div",
    "strong", "b", "em", "i", "u", "s", "sub", "sup", "mark", "small",
    "h1", "h2", "h3", "h4", "h5", "h6",
    "ul", "ol", "li",
    "blockquote", "pre", "code",
    "a", "img", "figure", "figcaption",
    "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption",
  ],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "title", "width", "height", "loading"],
    th: ["colspan", "rowspan", "scope"],
    td: ["colspan", "rowspan"],
    ol: ["start"],
  },
  // Links may point to web pages, email addresses and phone numbers.
  allowedSchemes: ["http", "https", "mailto", "tel"],
  // Images only over https (no data:, no http:).
  allowedSchemesByTag: { img: ["https"] },
  allowedSchemesAppliedToAttributes: ["href", "src"],
  allowProtocolRelative: false,
  // Drop the content of these tags as well as the tags themselves
  nonTextTags: ["script", "style", "textarea", "option", "noscript", "iframe", "object", "embed"],
  transformTags: {
    // A link opened in a new tab must not get a handle on this page
    a: (tagName, attribs) => ({
      tagName,
      attribs: {
        ...attribs,
        ...(attribs.target === "_blank" ? { rel: "noopener noreferrer" } : {}),
      },
    }),
  },
};

export function sanitizeRichHtml(html: string): string;
export function sanitizeRichHtml(html: string | null | undefined): string | null;
export function sanitizeRichHtml(html: string | null | undefined): string | null {
  if (html == null) return null;
  return sanitizeHtml(html, options);
}
