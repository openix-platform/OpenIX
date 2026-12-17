#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Continental Virtual POS Adapter Package (Europe, Americas, Asia/MENA, Africa)."""
from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from payment_providers import PaymentProviderAdapter


def build_continental_adapters() -> dict[str, "PaymentProviderAdapter"]:
    """Instantiate and return all 18 continental first-class Virtual POS adapters."""
    from payment_adapters.africa import get_africa_adapters
    from payment_adapters.americas import get_americas_adapters
    from payment_adapters.asia import get_asia_adapters
    from payment_adapters.europe import get_europe_adapters

    adapters: dict[str, "PaymentProviderAdapter"] = {}
    adapters.update(get_europe_adapters())
    adapters.update(get_americas_adapters())
    adapters.update(get_asia_adapters())
    adapters.update(get_africa_adapters())
    return adapters
