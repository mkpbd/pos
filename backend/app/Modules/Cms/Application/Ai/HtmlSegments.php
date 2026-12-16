<?php

namespace App\Modules\Cms\Application\Ai;

use DOMDocument;
use DOMElement;
use DOMNode;
use DOMXPath;

/**
 * CE3: the smallest text blocks of a (sanitized) rich text — paragraphs, headings, list items,
 * FAQ questions, table cells, captions and quotes that hold no other such block — as their inner
 * HTML, and the same text with those blocks' contents replaced. The AI rewrites or translates the
 * pieces one by one, so pictures, buttons, boxes, columns and tables keep their place; the caller
 * sanitizes the rebuilt HTML again.
 */
final class HtmlSegments
{
    private const BLOCKS = ['p', 'h2', 'h3', 'h4', 'li', 'summary', 'th', 'td', 'figcaption', 'blockquote'];

    private DOMDocument $doc;

    /** @var list<DOMElement> */
    private array $leaves = [];

    public function __construct(string $html)
    {
        $this->doc = self::load($html);
        $xpath = new DOMXPath($this->doc);
        $any = implode(' or ', array_map(fn (string $tag) => "self::{$tag}", self::BLOCKS));
        foreach ($xpath->query("//body//*[{$any}]") ?: [] as $node) {
            if (! $node instanceof DOMElement || trim($node->textContent) === '') {
                continue;
            }
            // Only the innermost block: a list item or cell holding paragraphs gives its paragraphs.
            if (($xpath->query(".//*[{$any}]", $node)?->length ?? 0) > 0) {
                continue;
            }
            $this->leaves[] = $node;
        }
    }

    /**
     * @return list<string> the pieces' inner HTML, in document order
     */
    public function pieces(): array
    {
        return array_map(fn (DOMElement $leaf) => self::inner($leaf), $this->leaves);
    }

    /**
     * The HTML with each piece's content replaced by the given HTML (same count, same order).
     *
     * @param  list<string>  $pieces
     */
    public function rebuild(array $pieces): string
    {
        foreach ($this->leaves as $i => $leaf) {
            while ($leaf->firstChild !== null) {
                $leaf->removeChild($leaf->firstChild);
            }
            $fragment = self::load($pieces[$i] ?? '');
            $body = $fragment->getElementsByTagName('body')->item(0);
            foreach ($body !== null ? iterator_to_array($body->childNodes) : [] as $child) {
                $leaf->appendChild($this->doc->importNode($child, true));
            }
        }
        $body = $this->doc->getElementsByTagName('body')->item(0);

        return $body !== null ? self::inner($body) : '';
    }

    private static function inner(DOMNode $node): string
    {
        $html = '';
        foreach ($node->childNodes as $child) {
            $html .= $node->ownerDocument?->saveHTML($child) ?? '';
        }

        return trim($html);
    }

    private static function load(string $html): DOMDocument
    {
        $doc = new DOMDocument('1.0', 'UTF-8');
        // libxml's HTML parser does not know <details>/<summary>; it keeps them as plain elements.
        $doc->loadHTML('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>'.$html.'</body></html>', LIBXML_NOERROR | LIBXML_NOWARNING | LIBXML_NONET);

        return $doc;
    }
}
