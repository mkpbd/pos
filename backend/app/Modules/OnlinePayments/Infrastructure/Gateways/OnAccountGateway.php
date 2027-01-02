<?php

namespace App\Modules\OnlinePayments\Infrastructure\Gateways;

use App\Modules\OnlinePayments\Domain\GatewayCode;
use App\Modules\OnlinePayments\Domain\GatewayInitiation;
use App\Modules\OnlinePayments\Domain\PaymentGateway;

/**
 * CT3: the order is confirmed at once and its total becomes the member's due when it is
 * delivered; they pay it later like any other due (a customer payment). Orders checks the
 * credit limit before the order is placed.
 */
final class OnAccountGateway implements PaymentGateway
{
    public function code(): GatewayCode
    {
        return GatewayCode::OnAccount;
    }

    public function initiate(array $order): GatewayInitiation
    {
        return new GatewayInitiation(awaitsPayment: false);
    }

    public function supportsRefund(): bool
    {
        return false;
    }
}
