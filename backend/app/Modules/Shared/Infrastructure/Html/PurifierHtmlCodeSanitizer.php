<?php

namespace App\Modules\Shared\Infrastructure\Html;

use App\Modules\Shared\Application\Contracts\HtmlCodeSanitizer;
use HTMLPurifier;
use HTMLPurifier_Config;
use HTMLPurifier_HTMLDefinition;
use HTMLPurifier_URIDefinition;

/**
 * HTMLPurifier with the wider whitelist of content pages written as HTML code (RP CP1).
 * Rich text keeps the narrow {@see PurifierHtmlSanitizer}. Built once per process; the
 * compiled definitions are cached next to the rich-text ones under their own id.
 */
class PurifierHtmlCodeSanitizer implements HtmlCodeSanitizer
{
    /** Elements HTMLPurifier does not know (HTML5); all take flow content. */
    private const BLOCKS_HTML5 = ['section', 'article', 'header', 'footer', 'aside', 'nav', 'main'];

    private const ALLOWED = 'div,span,section,article,header,footer,aside,nav,main,h1,h2,h3,h4,h5,h6,p,'
        .'a[href|title|target],img[src|alt|width|height|loading],ul,ol,li,dl,dt,dd,'
        .'table,caption,thead,tbody,tfoot,tr,th[colspan|rowspan|scope],td[colspan|rowspan],'
        .'figure,figcaption,blockquote,strong,em,b,i,u,s,small,sup,sub,mark,code,pre,br,hr,'
        .'*[class|id|style|role|aria-label|aria-hidden]';

    /** Ids the store's own page uses; an owner's element may not take them. */
    private const RESERVED_IDS = ['root', 'main', 'mobile-search'];

    private ?HTMLPurifier $purifier = null;

    /**
     * @param  list<string>  $imagePrefixes  URL prefixes images may be loaded from
     */
    public function __construct(private readonly array $imagePrefixes) {}

    public function clean(string $html): string
    {
        return trim(($this->purifier ??= $this->build())->purify($html));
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
        $config->set('Attr.EnableID', true);
        $config->set('Attr.IDBlacklist', self::RESERVED_IDS);
        // style="": HTMLPurifier's CSS filter (colours, fonts, spacing, borders, sizes) plus display /
        // visibility / overflow / opacity and border-radius; position stays out. Flex and grid
        // layouts go through classes and the page's CSS (CP2).
        $config->set('CSS.AllowTricky', true);
        $config->set('CSS.Proprietary', true);
        $config->set('URI.AllowedSchemes', ['http' => true, 'https' => true, 'mailto' => true, 'tel' => true]);
        $config->set('Attr.AllowedFrameTargets', ['_blank']);
        $config->set('HTML.TargetNoopener', true);
        $config->set('HTML.TargetNoreferrer', true);
        // Bump the revisions whenever the definitions below change (they are cached).
        $config->set('HTML.DefinitionID', 'pos-page-code');
        $config->set('HTML.DefinitionRev', 1);
        $config->set('URI.DefinitionID', 'pos-page-code-uri');
        $config->set('URI.DefinitionRev', 1);

        $html = $config->maybeGetRawHTMLDefinition();
        if ($html instanceof HTMLPurifier_HTMLDefinition) {
            foreach (self::BLOCKS_HTML5 as $element) {
                $html->addElement($element, 'Block', 'Flow', 'Common');
            }
            $html->addElement('figure', 'Block', 'Optional: (figcaption, Flow) | (Flow, figcaption) | Flow', 'Common');
            $html->addElement('figcaption', 'Inline', 'Flow', 'Common');
            $html->addElement('mark', 'Inline', 'Inline', 'Common');
            $html->addAttribute('img', 'loading', 'Enum#lazy,eager');
            foreach (['div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'img', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'figure', 'figcaption', 'blockquote', 'strong', 'em', 'b', 'i', 'u', 's', 'small', 'sup', 'sub', 'mark', 'code', 'pre', 'hr', ...self::BLOCKS_HTML5] as $element) {
                $html->addAttribute($element, 'role', 'Text');
                $html->addAttribute($element, 'aria-label', 'Text');
                $html->addAttribute($element, 'aria-hidden', 'Enum#true,false');
            }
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
