<?php

namespace App\Modules\Storefront\Domain;

/**
 * The store page a section stands on: the homepage, or the shop page (SGP1), where sections are
 * the product groups above the full product list ("Popular products", "New arrivals", …).
 */
enum SectionPlacement: string
{
    case Home = 'home';
    case Shop = 'shop';

    /**
     * The shop page's automatic groups every store starts with: [source, title, Bangla title].
     */
    public const SHOP_DEFAULTS = [
        ['best_sellers', 'Popular products', 'জনপ্রিয় পণ্য'],
        ['new_arrivals', 'New arrivals', 'নতুন পণ্য'],
    ];

    /**
     * Section types the page can have.
     *
     * @return list<SectionType>
     */
    public function types(): array
    {
        return match ($this) {
            self::Home => SectionType::cases(),
            self::Shop => [SectionType::ProductCarousel],
        };
    }

    public function maxSections(): int
    {
        return match ($this) {
            self::Home => 40,
            self::Shop => 10,
        };
    }

    public function limitMessage(): string
    {
        return match ($this) {
            self::Home => "The homepage can have at most {$this->maxSections()} sections.",
            self::Shop => "The shop page can have at most {$this->maxSections()} product groups.",
        };
    }
}
