import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Order } from '../../lib/types'
import { setAccessToken, storeRefreshToken } from '../../lib/api'
import { jsonResponse, stubFetch } from '../../test/helpers'
import { makeUser, renderPage } from '../../test/render'
import { OrderDetailPage } from './OrderDetailPage'

const order: Order = {
  id: 'order-1',
  reference: 'ORD-0001',
  buyer: 'user-1',
  supplier: 'supp-1',
  supplier_name: 'Demo Surgical Supplies',
  status: 'pending_payment',
  currency: 'XOF',
  subtotal: '150000',
  total: '150000',
  shipping_name: 'Clinic Store',
  shipping_address: '12 Rue de la Paix, Ouagadougou',
  shipping_phone: '+226 70 00 00 00',
  placed_at: '2026-12-01T10:00:00Z',
  paid_at: null,
  cancelled_at: null,
  cancel_reason: '',
  items: [
    {
      id: 'oi-1',
      product: 'prod-1',
      product_name: 'Adson Forceps',
      product_sku: 'FRC-001',
      product_description: 'Toothed forceps, 12 cm.',
      quantity: 2,
      unit_price: '75000',
      line_total: '150000',
    },
  ],
  payments: [],
  refunds: [],
  shipment: null,
  dispute: null,
}

describe('OrderDetailPage', () => {
  beforeEach(() => {
    localStorage.clear()
    setAccessToken('access-1')
    storeRefreshToken('refresh-1')
  })

  it('renders the items table inside a horizontal scroll wrapper', async () => {
    const fetcher = stubFetch()
    fetcher.on('/users/me/', () => jsonResponse(makeUser()))
    fetcher.on('/marketplace/orders/order-1/', () => jsonResponse(order))

    renderPage(<OrderDetailPage />, {
      route: '/marketplace/orders/order-1',
      path: '/marketplace/orders/:id',
    })

    const table = await screen.findByRole('table')
    expect(table.closest('.data-table-wrap')).not.toBeNull()
  })
})
