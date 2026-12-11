<?php

namespace App\Modules\Shared\Application\Contracts;

/**
 * Cleans HTML that staff wrote as code (RP CP1: content pages in HTML mode). A wider
 * whitelist than {@see HtmlSanitizer} — layout elements, `class`, `id`, inline `style`
 * through the CSS filter, a few ARIA attributes — but still never scripts, styles, frames,
 * objects, forms, event handlers or javascript: URLs, and images only from the
 * organization's own media storage.
 */
interface HtmlCodeSanitizer extends HtmlSanitizer {}
