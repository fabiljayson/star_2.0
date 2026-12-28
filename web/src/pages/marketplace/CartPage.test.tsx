import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { CartItem, Product } from '../../lib/types'
import { setAccessToken, storeRefreshToken } from '../../lib/api'
import { jsonResponse, stubFetch } from '../../test/helpers'
import { makeUser, renderPage } from '../../test/render'
import { CartPage } from './CartPage'

const product: Product = {
  id: 'prod-1',
  supplier: 'supp-1',
  supplier_name: 'Demo Surgical Supplies',
  category: 'cat-1',
  category_name: 'Forceps',
  name: 'Adson Forceps',
  description: 'Toothed forceps, 12 cm.',
  sku: 'FRC-001',
  image: 'marketplace/products/artery-forceps.jpg',
  image_url: 'http://api.test/static/marketplace/products/artery-forceps.jpg',
  image_credit: 'Splarka · public domain',
  unit_price: '75000',
  currency: 'XOF',
  available_quantity: 14,
  reserved_quantity: 2,
  free_quantity: 12,
  is_published: true,
  approval_status: 'approved',
  is_active: true,
}

const cartItem: CartItem = {
  id: 'cart-1',
  product: 'prod-1',
  product_detail: product,
  quantity: 2,
  line_total: '150000',
}

describe('CartPage', () => {
  beforeEach(() => {
    localStorage.clear()
    setAccessToken('access-1')
    storeRefreshToken('refresh-1')
  })

  it('renders the items table inside a horizontal scroll wrapper', async () => {
    const fetcher = stubFetch()
    fetcher.on('/users/me/', () => jsonResponse(makeUser()))
    fetcher.on('/marketplace/cart/', () =>
      jsonResponse({ count: 1, next: null, previous: null, results: [cartItem] }),
    )

    renderPage(<CartPage />, { route: '/marketplace/cart' })

    const table = await screen.findByRole('table')
    expect(table.closest('.data-table-wrap')).not.toBeNull()
  })
})
