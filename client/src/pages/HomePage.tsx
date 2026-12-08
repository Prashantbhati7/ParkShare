import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  ChevronDown,
  Compass,
  LocateFixed,
} from 'lucide-react';
import { Button } from '../components/ui/Primitives';

export function HomePage() {
  return (
    <div className="relative overflow-x-clip bg-[var(--ps-asphalt)] text-[var(--ps-chalk)]">
      <section className="relative flex min-h-[calc(100vh-4rem)] flex-col items-center justify-between overflow-hidden border-b-2 border-[var(--ps-concrete)] px-4 pb-10 pt-8 sm:px-6 sm:pt-12">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <img
            src="/assets/hero/aerial-lot.jpg"
            alt=""
            width={480}
            height={359}
            decoding="async"
            className="ps-scroll-hero-backdrop ps-mask-fade-edges h-full w-full object-cover opacity-[0.12] grayscale contrast-125"
          />
          <div className="asphalt-grid absolute inset-0 opacity-70" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_78%_58%_at_50%_46%,transparent_28%,var(--ps-asphalt)_100%)]" />
        </div>

        {/* <div className="ps-animate-enter relative z-30 flex items-center gap-3 border-b border-[var(--ps-concrete)] pb-2 font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--ps-stencil)]">
          <span className="h-2 w-2 rounded-full bg-[var(--ps-bay-free)]" />
          <span> Live GPS Hold · Razorpay Verified</span>
        </div> */}

        <div className="relative my-auto flex w-full max-w-6xl flex-col items-center pt-4 sm:pt-8">
          <h1
            aria-label="Smart Urban Parking"
            className="ps-scroll-hero-text ps-animate-enter relative z-10 w-full select-none text-center font-display"
          >
            <span className="ps-hero-outline-text block font-bold uppercase leading-[0.84] tracking-[-0.045em]  text-[clamp(2.85rem,9.2vw,8.25rem)]">
              SMART URBAN
            </span>
            <span className="mt-1 block font-bold  uppercase leading-[0.82] tracking-[-0.05em] text-[var(--ps-chalk)] text-[clamp(3.35rem,11.8vw,10.6rem)]">
              PARKING
            </span>
          </h1>

          <div className="ps-scroll-hero-cars pt-9 ps-animate-enter-delay relative z-20 -mt-10 w-full max-w-4xl px-2 sm:-mt-20 md:-mt-28 lg:-mt-32">
            <img
             loading='lazy'
              src="/assets/hero/fleet-front-depth.png"
              alt="Five vehicles lined up in front of ParkShare typography"
              width={850}
              height={181}
              decoding="async"
              className="mx-auto w-full mt-12 pt-1 select-none object-contain drop-shadow-[0_26px_24px_rgba(0,0,0,0.92)]"
            />
            <div
              aria-hidden="true"
              className="mx-auto -mt-2 h-4 w-4/5 rounded-full bg-black/85 blur-md"
            />
          </div>

          <div className="ps-ticket-cut relative z-30 mt-5 w-full max-w-2xl border border-[var(--ps-concrete-strong)] bg-[var(--ps-curb)] px-6 py-5 shadow-[6px_6px_0_rgba(0,0,0,0.65)] sm:px-8">
            <div className="flex flex-col items-center justify-between gap-4 sm:flex-row sm:text-left text-center">
              <p className="max-w-sm text-sm leading-relaxed text-[var(--ps-stencil)]">
                Claim an open private bay around your GPS in seconds—or rent out an empty space for
                hourly and daily stays.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2.5 shrink-0">
                <Link to="/explore">
                  <Button size="lg" leftIcon={<LocateFixed className="h-4 w-4" />}>
                    <span>Reserve near me</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/host">
                  <Button size="lg" variant="secondary" leftIcon={<Building2 className="h-4 w-4" />}>
                    List a bay
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>

        <a
          href="#how-parkshare-works"
          className="relative z-30 mt-8 inline-flex min-h-[44px] items-center gap-2.5 px-3 font-mono text-xs uppercase tracking-[0.18em] text-[var(--ps-stencil)] transition-colors hover:text-[var(--ps-paint)]"
        >
          <span>Scroll to inspect bay flow</span>
          <ChevronDown className="ps-animate-scroll-cue h-4 w-4 text-[var(--ps-paint)]" />
        </a>
      </section>

      <section
        id="how-parkshare-works"
        className="ps-offscreen-section relative border-b border-[var(--ps-concrete)] bg-[var(--ps-asphalt)] py-20 sm:py-28"
      >
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <div className="ps-view-reveal relative overflow-hidden lg:col-span-7">
            <div className="relative h-[300px] sm:h-[360px]">
              <img
                src="/assets/hero/aerial-lot.jpg"
                alt="Aerial view of marked urban parking stalls"
                width={480}
                height={359}
                loading="lazy"
                decoding="async"
                className="ps-view-back h-full w-full object-cover opacity-60 brightness-75 contrast-115"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[var(--ps-asphalt)]/30 via-transparent to-[var(--ps-asphalt)]" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[var(--ps-asphalt)] via-transparent to-[var(--ps-asphalt)]/70" />
              <img
                src="/assets/hero/topdown-cars.png"
                alt="Top-down vehicles entering available parking slots"
                width={459}
                height={334}
                loading="lazy"
                decoding="async"
                className="ps-animate-topdown ps-view-front pointer-events-none absolute inset-0 m-auto h-[84%] w-[84%] object-contain drop-shadow-[0_18px_20px_rgba(0,0,0,0.88)]"
              />
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-[var(--ps-concrete)] pt-2 font-mono text-xs text-[var(--ps-stencil)]">
              <span>Live blue-dot tracking · re-scans after 300 m</span>
              <span className="text-[var(--ps-bay-free)]">OSRM street route ready</span>
            </div>
          </div>

          <div className="ps-view-reveal border-l-4 border-[var(--ps-paint)] pl-5 lg:col-span-5">
            <h2 className="text-3xl font-bold tracking-tight text-[var(--ps-chalk)] sm:text-4xl">
              Your GPS finds open stalls—verified for the whole stay.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-[var(--ps-stencil)] sm:text-base">
              ParkShare reads your current location automatically, sorts nearest active bays first,
              and verifies a single physical space stays clear for your entire window—plus draws a
              live OSRM driving route before you book.
            </p>
          </div>
        </div>
      </section>

      <section className="ps-offscreen-section relative border-b border-[var(--ps-concrete)] bg-black py-20 sm:py-28">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <div className="ps-perspective-stage order-2 lg:order-1 lg:col-span-5">
            <div className="ps-tilted-sheet border border-[var(--ps-concrete-strong)] bg-[var(--ps-curb)] p-6 shadow-[8px_8px_0_rgba(229,154,36,0.2)]">
              <div className="flex items-center justify-between border-b border-dashed border-[var(--ps-concrete-strong)] pb-3 font-mono text-xs uppercase text-[var(--ps-paint)]">
                <span>Hold Protocol</span>
                <span>10:00 Window</span>
              </div>
              <h2 className="mt-4 text-2xl font-bold tracking-tight text-[var(--ps-chalk)] sm:text-3xl">
                One bay held exclusively while you pay.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[var(--ps-stencil)]">
                Tapping Reserve writes an exclusion-locked hold in PostgreSQL on your assigned stall.
                Every rupee—base parking fare, platform fee, and GST—is broken down before capture.
              </p>
              <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[var(--ps-concrete)] pt-4 font-mono text-xs">
                <div>
                  <div className="text-[var(--ps-muted)]">Overlap rule</div>
                  <div className="mt-0.5 text-[var(--ps-chalk)]">23P01 stall lock</div>
                </div>
                <div>
                  <div className="text-[var(--ps-muted)]">Public zone</div>
                  <div className="mt-0.5 text-[var(--ps-chalk)]">~150 m privacy offset</div>
                </div>
              </div>
            </div>
          </div>

          <div className="order-1 flex justify-center lg:order-2 lg:col-span-7">
            <img
              src="/assets/hero/bay-isometric.jpg"
              alt="Isometric 3D multi-bay lot showing reserved spaces"
              width={940}
              height={887}
              loading="lazy"
              decoding="async"
              className="ps-view-front ps-mask-radial-dark max-h-[380px] w-full object-contain mix-blend-screen"
            />
          </div>
        </div>
      </section>

      <section className="ps-offscreen-section relative bg-[var(--ps-asphalt)] py-20 sm:py-28">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="relative flex flex-col items-center">
            <h2 className="ps-view-back ps-hero-outline-text z-10 select-none text-center font-bold uppercase leading-[0.86] tracking-[-0.04em] text-[clamp(2.35rem,7.8vw,6rem)]">
              GATE UNLOCKED
            </h2>
            <img
              src="/assets/hero/lineup-luxury.png"
              alt="Front-facing lineup of parked vehicles"
              width={576}
              height={101}
              loading="lazy"
              decoding="async"
              className="ps-view-front relative z-20 -mt-4 w-full max-w-3xl object-contain drop-shadow-[0_22px_26px_rgba(0,0,0,0.9)] sm:-mt-9"
            />
          </div>

          <div className="ps-ticket-cut mt-8 border border-[var(--ps-concrete-strong)] bg-[var(--ps-curb)]">
            <div className="grid divide-y divide-dashed divide-[var(--ps-concrete-strong)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="p-5">
                <div className="font-mono text-xs uppercase text-[var(--ps-paint)]">
                  Razorpay Checkout
                </div>
                <p className="mt-2 text-sm text-[var(--ps-chalk)]">
                  Pay via UPI or card inside Razorpay Checkout with server-side HMAC verification.
                </p>
              </div>
              <div className="p-5">
                <div className="font-mono text-xs uppercase text-[var(--ps-bay-free)]">
                  QR &amp; Exact Pin
                </div>
                <p className="mt-2 text-sm text-[var(--ps-chalk)]">
                  Host entry notes, exact gate coordinates, and your QR ticket pass unlock at once.
                </p>
              </div>
              <div className="p-5">
                <div className="font-mono text-xs uppercase text-[var(--ps-stencil)]">
                  Late-Hold Refund
                </div>
                <p className="mt-2 text-sm text-[var(--ps-chalk)]">
                  If a hold expired and another car booked the stall, an automatic full refund runs.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="ps-offscreen-section border-t border-[var(--ps-concrete)] bg-[var(--ps-curb)] py-20 sm:py-24">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <div className="relative flex items-center justify-center lg:col-span-6">
            <div
              aria-hidden="true"
              className="ps-view-back ps-hero-outline-text pointer-events-none absolute inset-x-0 top-2 z-0 text-center font-bold uppercase leading-[0.86] tracking-[-0.04em] text-[clamp(3.2rem,8.5vw,6rem)]"
            >
              HOST
              <br />
              BAYS
            </div>
            <img
              src="/assets/hero/garage-isometric.png"
              alt="Multi-level parking structure for host listings"
              width={491}
              height={361}
              loading="lazy"
              decoding="async"
              className="ps-view-front relative z-20 max-h-[320px] w-auto object-contain drop-shadow-[0_24px_28px_rgba(0,0,0,0.9)]"
            />
          </div>

          <div className="space-y-4 lg:col-span-6">
            <h2 className="text-3xl font-bold tracking-tight text-[var(--ps-chalk)] sm:text-4xl">
              Have an empty bay or driveway? Put it on the map.
            </h2>
            <p className="text-sm leading-relaxed text-[var(--ps-stencil)] sm:text-base">
              Pin your entrance right on OpenStreetMap, set hourly and daily rates, mark weekly open
              hours, verify KYC and bank details, and collect payouts on completed bookings.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link to="/host">
                <Button size="lg" leftIcon={<Building2 className="h-4 w-4" />}>
                  <span>Open Host Studio</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link to="/account">
                <Button size="lg" variant="outline">
                  Verify KYC &amp; Garage
                </Button>
              </Link>
            </div>
          </div>
        </div>

        <div className="mx-auto mt-16 max-w-4xl border-t border-dashed border-[var(--ps-concrete-strong)] px-4 pt-12 text-center sm:px-6">
          <img
            src="/assets/hero/parked-row.png"
            alt="Angled row of parked cars across vehicle classes"
            width={366}
            height={119}
            loading="lazy"
            decoding="async"
            className="ps-view-front mx-auto w-full max-w-xl object-contain drop-shadow-[0_20px_24px_rgba(0,0,0,0.88)]"
          />
          <p className="mx-auto mt-4 max-w-lg text-sm text-[var(--ps-stencil)]">
            Two-wheelers, hatchbacks, sedans, SUVs, and large bays—matched automatically against
            each space’s height, width, and length clearance.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <Link to="/explore">
              <Button size="lg" leftIcon={<Compass className="h-4 w-4" />}>
                Open Live Parking Map
              </Button>
            </Link>
            <Link to="/bookings">
              <Button size="lg" variant="outline">
                View My Bookings
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
