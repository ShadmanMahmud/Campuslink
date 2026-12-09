import { NavLink, Route, Routes } from 'react-router-dom'
import { TabNavigation } from '../ui/InteractionControls'
import ListingDetails from './ListingDetails'
import { EditListing, NewListing } from './ListingForm'
import ListingsPage from './ListingsPage'
import './marketplace.css'

export default function Marketplace({ userId }: { userId: string }) {
  return (
    <main className="container marketplace">
      <TabNavigation aria-label="Marketplace" className="marketplace-nav">
        <NavLink end to="/marketplace">Browse listings</NavLink>
        <NavLink to="/marketplace/mine">My Listings</NavLink>

      </TabNavigation>
      <Routes>
        <Route index element={<ListingsPage key="browse" userId={userId} />} />
        <Route path="mine" element={<ListingsPage key="mine" userId={userId} mine />} />
        <Route path="new" element={<NewListing userId={userId} />} />
        <Route path=":listingId" element={<ListingDetails userId={userId} />} />
        <Route path=":listingId/edit" element={<EditListing userId={userId} />} />
        <Route path="*" element={<p>This Marketplace page is unavailable.</p>} />
      </Routes>
    </main>
  )
}
