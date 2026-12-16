<?php

namespace App\Modules\Cart\Tests\Unit;

use App\Modules\Cart\Domain\CartExtras;
use PHPUnit\Framework\TestCase;

class CartExtrasTest extends TestCase
{
    public function test_savings_add_the_crossed_out_prices_and_the_discounts(): void
    {
        $line = fn (string $quantity, string $price, ?string $compareAt) => ['quantity' => $quantity, 'unit_price' => $price, 'compare_at_price' => $compareAt];

        $this->assertSame('0.00', CartExtras::savings([], '0.00', 'BDT'));
        $this->assertSame('0.00', CartExtras::savings([$line('2.000', '450.00', null), $line('1.000', '50.00', '40.00')], '0.00', 'BDT'));
        $this->assertSame('72.75', CartExtras::savings([$line('2.000', '120.00', '140.00'), $line('1.500', '60.50', '62.00')], '30.50', 'BDT'));
    }

    public function test_free_delivery_names_the_zones_of_the_nearest_threshold(): void
    {
        $zone = fn (string $name, ?string $freeOver) => ['zone' => $name, 'free_over' => $freeOver];

        $this->assertNull(CartExtras::freeDelivery([], '900.00'));
        $this->assertNull(CartExtras::freeDelivery([$zone('Dhaka', null), $zone('Sylhet', '0.00')], '900.00'));
        $this->assertSame(
            ['zones' => ['Dhaka'], 'free_over' => '2000.00', 'remaining' => '1100.00', 'percent' => 45],
            CartExtras::freeDelivery([$zone('Sylhet', '3000.00'), $zone('Dhaka', '2000.00'), $zone('Khulna', null)], '900.00'),
        );
        // One threshold everywhere: no zone to name. Never 100 % before it is reached.
        $this->assertSame(
            ['zones' => [], 'free_over' => '2000.00', 'remaining' => '0.01', 'percent' => 99],
            CartExtras::freeDelivery([$zone('Dhaka', '2000.00'), $zone('Sylhet', '2000.00')], '1999.99'),
        );
        $this->assertSame(
            ['zones' => [], 'free_over' => '2000.00', 'remaining' => '0.00', 'percent' => 100],
            CartExtras::freeDelivery([$zone('Dhaka', '2000.00')], '2000.00'),
        );
    }
}
