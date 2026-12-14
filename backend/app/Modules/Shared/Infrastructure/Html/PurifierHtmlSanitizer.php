<?php

namespace App\Modules\Shared\Infrastructure\Html;

use App\Modules\Shared\Application\Contracts\HtmlSanitizer;
use HTMLPurifier;
use HTMLPurifier_Config;
use HTMLPurifier_HTMLDefinition;
use HTMLPurifier_URIDefinition;

/**
 * HTMLPurifier with the ADR-009 whitelist. Built once per process; the compiled
 * definitions are cached under storage/framework/cache/htmlpurifier.
 */
class PurifierHtmlSanitizer implements HtmlSanitizer
{
    // Tables: cells may span rows/columns (the editor writes colspan/rowspan); column widths,
    // <colgroup>/<col> and inline styles are dropped, the store styles tables itself.
    // CE2: the editor's design blocks (button, info box, columns, FAQ item) are plain elements with
    // classes from CLASSES only; any other class is dropped, and the store styles the blocks itself.
    private const ALLOWED = 'p[class],h2,h3,h4,strong,em,u,s,a[href|title|target|class],ul,ol,li,blockquote,'
        .'img[src|alt|width|height],table,thead,tbody,tr,th[colspan|rowspan],td[colspan|rowspan],figure,figcaption,hr,br,'
        .'div[class],details[class],summary';

    /** CE2: the only classes kept (the editor's blocks, mirrored in the storefront and admin CSS). */
    public const CLASSES = [
        'cms-buttons', 'cms-btn', 'cms-btn-outline',
        'cms-box', 'cms-box-info', 'cms-box-success', 'cms-box-warning',
        'cms-cols', 'cms-col',
        'cms-faq',
    ];

    private ?HTMLPurifier $purifier = null;

    /**
     * @param  list<string>  $imagePrefixes  URL prefixes images may be loaded from
     */
    public function __construct(private readonly array $imagePrefixes) {}

    public function clean(string $html): string
    {
        return trim(self::unwrapPlainDivs(($this->purifier ??= $this->build())->purify($html)));
    }

    /**
     * CE2: a <div> is only a block holder (`cms-box`, `cms-cols`, `cms-col`); one left without a class
     * (pasted markup, a dropped class) is unwrapped and its content kept, as before divs were allowed.
     * The purified HTML is well formed, so opening and closing div tags pair up.
     */
    private static function unwrapPlainDivs(string $html): string
    {
        if (! str_contains($html, '<div>')) {
            return $html;
        }
        $parts = preg_split('~(<div\b[^>]*>|</div>)~', $html, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [$html];
        $open = [];
        $out = '';
        foreach ($parts as $part) {
            if (str_starts_with($part, '<div')) {
                $plain = $part === '<div>';
                $open[] = $plain;
                $out .= $plain ? '' : $part;
            } elseif ($part === '</div>') {
                $out .= array_pop($open) ? '' : $part;
            } else {
                $out .= $part;
            }
        }

        return $out;
    }

    private function build(): HTMLPurifier
    {
        $config = HTMLPurifier_Config::createDefault();

        $cache = storage_path('framework/cache/htmlpurifier');
        if (! is_dir($cache)) {
            @mkdir($cache, 0775, true);
        }
        $config->set('Cache.SerializerPath', $cache);
        $config->set('HTML.Allowed', self::ALLOWED);
        $config->set('URI.AllowedSchemes', ['http' => true, 'https' => true, 'mailto' => true]);
        $config->set('Attr.AllowedFrameTargets', ['_blank']);
        $config->set('HTML.TargetNoopener', true);
        $config->set('HTML.TargetNoreferrer', true);
        $config->set('Attr.AllowedClasses', self::CLASSES);
        // Bump the revisions whenever the definitions below change (they are cached).
        $config->set('HTML.DefinitionID', 'pos-rich-text');
        $config->set('HTML.DefinitionRev', 3);
        $config->set('URI.DefinitionID', 'pos-rich-text-uri');
        $config->set('URI.DefinitionRev', 1);

        $html = $config->maybeGetRawHTMLDefinition();
        if ($html instanceof HTMLPurifier_HTMLDefinition) {
            $html->addElement('figure', 'Block', 'Optional: (figcaption, Flow) | (Flow, figcaption) | Flow', 'Common');
            $html->addElement('figcaption', 'Inline', 'Flow', 'Common');
            // CE2: a FAQ item that opens on click (no `open` attribute: it starts closed).
            $html->addElement('details', 'Block', 'Flow', 'Common');
            $html->addElement('summary', 'Block', 'Inline', 'Common');
        }

        $uri = $config->maybeGetRawURIDefinition();
        if ($uri instanceof HTMLPurifier_URIDefinition) {
            $uri->addFilter(new OwnMediaImagesFilter, $config);
        }

        // The filter instance is cached with the definition, so its settings travel separately.
        OwnMediaImagesFilter::$prefixes = $this->imagePrefixes;

        return new HTMLPurifier($config);
    }
}
