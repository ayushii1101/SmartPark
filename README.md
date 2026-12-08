# SmartPark – Full-Stack Parking Management Platform

SmartPark is a web-based parking management and reservation platform that connects vehicle owners with parking space providers. It allows users to discover parking locations, book available spaces, make online payments, and manage reservations.

The platform also provides dedicated dashboards for parking owners, guards, and administrators to manage listings, bookings, and parking operations.

## Features

### User
- Search and explore available parking locations.
- View parking details and locations on Google Maps.
- Book parking spaces by selecting the required date and time.
- Make online payments through Razorpay.
- View and manage bookings.
- Access booking QR codes for parking verification.

### Parking Owner
- Create and manage parking listings.
- View booking information.
- Monitor parking activity.
- Invite and manage parking guards.

### Guard
- Access a dedicated guard dashboard.
- Scan booking QR codes.
- Verify booking and payment details.
- Record vehicle entry and exit.

### Admin
- Manage platform operations.
- Access administrative features.
- Review user feedback.
- Manage refund-related operations.

## Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, TypeScript |
| Styling | Tailwind CSS, shadcn/ui |
| Backend | TanStack Start, Nitro |
| Database | PostgreSQL |
| Backend Services | Supabase |
| Authentication | Supabase Auth |
| Payments | Razorpay |
| Maps | Google Maps API |
| Build Tool | Vite |
| Testing | Vitest |

## Project Structure

```text
SmartPark/
├── drizzle/
│   └── migrations/
├── public/
├── scripts/
├── src/
│   ├── components/
│   │   ├── smartpark/
│   │   └── ui/
│   ├── integrations/
│   │   └── supabase/
│   ├── lib/
│   ├── routes/
│   └── styles.css
├── supabase/
├── .env.example
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Getting Started

### Prerequisites

- Node.js
- npm
- A Supabase project
- Razorpay account for payment integration
- Google Maps API key

### Installation

1. Clone the repository:

```bash
git clone <your-repository-url>
```

2. Navigate to the project directory:

```bash
cd SmartPark
```

3. Install dependencies:

```bash
npm install
```

4. Create your environment file:

```bash
Copy-Item .env.example .env
```

5. Configure the required environment variables in `.env`.

6. Start the development server:

```bash
npm run dev
```

Open the local URL displayed in your terminal.

## Environment Variables

Configure the required credentials in your local `.env` file using `.env.example` as the reference.

The application uses environment configuration for:

- Supabase URL and credentials.
- Razorpay API credentials.
- Google Maps API configuration.

**Important:** Never commit your `.env` file or expose secret API keys in the repository.

## Payment Integration

SmartPark integrates Razorpay for online parking payments.

The application supports Razorpay Checkout with server-side payment verification and webhook-based payment status updates.

The project uses Razorpay Test Mode for development and testing.

## Database

SmartPark uses Supabase with PostgreSQL for data storage and management.

Database functionality includes:

- User and role management.
- Parking listings.
- Booking records.
- Payment records and events.
- Guard verification.
- Feedback and refund-related records.

Database migrations are maintained in the `drizzle/migrations/` directory.

## Security

- Supabase authentication.
- Role-based access control.
- PostgreSQL Row Level Security (RLS).
- Server-side payment verification.
- Protected server-side operations.

## Future Scope

- Integration with physical parking sensors.
- Camera-based vehicle recognition.
- Automated parking availability updates.
- Enhanced parking analytics.


---

*SmartPark – Simplifying parking discovery, reservations, and management.*