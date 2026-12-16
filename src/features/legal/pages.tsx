import { Link } from "@/lib/router-compat";
import { LegalDoc, type Section } from "./LegalDoc";
import { LEGAL } from "./config";

const Help = () => <>the <b>Help</b> section inside TES (open a ticket)</>;

/* ───────────────────────────── Funds & refunds ───────────────────────────── */
const FUNDS: Section[] = [
  { id: "what", title: "What TES is — and is not", body: <>
    <p>TES provides the marketplace workflow and order record. <b>TES does not sell goods or services and does not itself receive or hold customer funds.</b> Payments are processed by the provider shown at checkout. Where a provider-supported escrow arrangement is available, that provider holds and handles funds under its own terms while TES records the order, payment status and evidence.</p>
    <p>Because TES is not the seller or the payment provider, TES does not issue discretionary refunds or store credit. Any return of funds is handled by the payment provider under its terms and the applicable order, cancellation or dispute process. The current checkout is for testing only and does not move real money.</p></> },
  { id: "hold", title: "Who holds funds and why", body: <>
    <p>For a live order using a provider-supported escrow arrangement, the payment provider—not TES—holds and handles the funds under its terms. Funds are not available to the seller until the applicable order conditions are met, and are not returned to the buyer simply on request. <b>The current checkout is test-only; no real money is collected, held or released.</b></p></> },
  { id: "release", title: "When the payment provider may release or return funds", body: <>
    <ul>
      <li><b>To the seller</b> — when the buyer accepts the delivery, or when the inspection period ends without a dispute, subject to the provider's terms and supported release process.</li>
      <li><b>Back to the buyer</b> — when an order is declined or cancelled before dispatch, when goods cannot be bought or delivered as agreed, or when a dispute is decided in the buyer's favour, subject to the provider's terms and supported refund process.</li>
      <li><b>Another outcome</b> — where a dispute decision specifies a different allocation. A TES mediator or, for escalated cases, a community panel records the decision; the payment provider carries out any supported payment action.</li>
    </ul>
    <p>Any return of funds is processed by the payment provider under its terms. It is an <b>outcome of the order or dispute process</b>, not a discretionary refund from TES.</p></> },
  { id: "not", title: "What does not trigger a return", body: <>
    <ul>
      <li>Changing your mind after the seller has done what was agreed.</li>
      <li>Arrangements made privately, or promises made outside TES.</li>
      <li>A disagreement that was never raised in TES within the inspection period.</li>
    </ul></> },
  { id: "inapp", title: "Everything must be in TES", body: <>
    <p><b>Only what is recorded inside TES is considered.</b> Mediators, the community panel and customer support look at the order's messages, the files uploaded to the order or dispute, delivery handover records and tracking. This includes messages relayed through TES's own WhatsApp and Telegram bridge, which are stored on the order and count as in-app evidence. They do <b>not</b> consider agreements, screenshots, calls, voice notes or messages sent directly outside TES — for example straight on WhatsApp, by SMS, email or phone, without going through the TES bridge.</p>
    <p>So: agree the details, change them, ask for something or report a problem <b>in the order's messages</b> (or through the TES bridge). If something is said on a call, confirm it in a message straight afterwards. Put photos and documents on the order or dispute, not in another app.</p></> },
  { id: "fees", title: "Fees when funds are returned", body: <>
    <p>When a dispute affects a payment, the written decision of the mediator or, for escalated cases, the community panel (jury) states how each fee — TES service fee, delivery fee and any other fee shown on the order — is treated. TES records the decision; the payment provider carries out any supported payment action under its terms.</p>
    <p><b>Every party accepts the decision.</b> By taking part in an order, each buyer, seller, sourcer and transporter agrees in advance to accept the outcome of this process, including how fees are treated. Where the provider's terms allow an appeal, funds remain subject to the provider's hold until the appeal window closes.</p></> },
  { id: "problem", title: "How to raise a problem", body: <>
    <ol className="list-decimal space-y-1.5 pl-5">
      <li>Open the order and choose <b>Report a problem</b> within the inspection period.</li>
      <li>Say what is wrong and attach evidence inside TES.</li>
      <li>For a live provider-supported payment, the provider handles any hold while a case is open, subject to its terms. A mediator reviews both sides and records a decision; both sides see the same case. The current test checkout does not move real money.</li>
    </ol>
    <p>If you need help understanding a step, use <Help />.</p></> },
  { id: "wallet", title: "Wallets and withdrawals", body: <>
    <p>TES wallet deposits and withdrawals are currently unavailable. Do not send money to previously issued virtual account numbers or use an off-platform payment method. Historical balance and transaction records remain available for reconciliation and support only; they cannot be used to fund a new order. Any future payout service will be described before it is enabled.</p>
    <p>The timing and availability of any future payment or payout service will depend on the payment provider and the receiving bank.</p></> },
];
export function FundsPolicyPage() {
  return <LegalDoc docTitle="Funds & refunds" title="How provider-managed payments and disputes work"
    summary={<>For live provider-supported orders, the payment provider—not TES—holds and handles funds under its terms. TES records the order and dispute outcome. The current checkout is test-only and does not move real money.</>} sections={FUNDS} />;
}

/* ───────────────────────────── Terms ───────────────────────────── */
const TERMS: Section[] = [
  { id: "service", title: "The service", body: <>
    <p>TES lets buyers, sellers, transporters and sourcers agree an order, record payment status, track delivery and resolve disagreements. TES is not a party to the sale between buyer and seller, is not a bank, and does not guarantee the quality of goods or the behaviour of any user. Payments are processed by the third-party provider shown at checkout. TES does not itself receive or hold customer funds. The current checkout is test-only and does not move real money.</p></> },
  { id: "accounts", title: "Your account", body: <>
    <ul>
      <li>You must be at least {LEGAL.minimumAge} and able to enter a contract.</li>
      <li>Give accurate details and use your real legal name. Where a provider-supported payout is available, the provider may require a bank account in your own name.</li>
      <li>Your account type (buyer, seller, transporter or sourcer) is set when you register. Identity or business verification may be required for higher-value activity, provider onboarding, payout setup where available, or account safety.</li>
      <li>Keep your password private. You are responsible for activity on your account until you tell us it was compromised.</li>
    </ul></> },
  { id: "use", title: "Using TES properly", body: <>
    <p>Do not use TES for illegal goods or services, fraud, money laundering, or to avoid paying fees or the escrow process by arranging a deal inside TES and completing it outside. Do not post false information, harass anyone, or try to reach another person's data or funds.</p></> },
  { id: "escrow", title: "Escrow", body: <>
    <p>When a buyer pays through a provider-supported order flow, the payment provider holds and handles any escrow funds under its terms. TES records the order and dispute outcome but does not itself hold customer funds. By using the order flow, you agree to the <Link to="/funds-policy">Funds &amp; refunds policy</Link> and the provider's applicable terms.</p></> },
  { id: "fees", title: "Fees", body: <>
    <p><b>TES service charge.</b> When live settlement is enabled, the service charge for a completed deal will be shown before the parties confirm the order (currently configured at 3.55%). It is payable by the <b>seller</b> and is intended to be deducted from the seller's payout when the payment provider completes a supported release. Buyers pay no TES service charge. The current test environment does not collect real money or make payouts.</p>
    <p><b>Your first deal is free.</b> A seller's first completed deal carries no service charge. The receipt shows it as "Free".</p>
    <p><b>Other amounts.</b> A delivery fee, where there is one, is shown before you confirm and goes to the transporter; who pays it (buyer, seller or split) is part of the order. A deal agent's commission, where there is one, is shown on the deal and comes out of the seller's payout. TES adds no other charges.</p>
    <p><b>Receipts.</b> When an order is completed, every person involved gets an itemised receipt in TES (Receipts) and by email where the account has an email address. It lists each amount and adds up to exactly what was paid or received.</p>
    <p>If you do not agree with a fee, do not confirm. When funds are returned after a dispute, fees follow the decision of the mediator or community panel, and every party agrees to accept that decision (see the <Link to="/funds-policy">Funds &amp; refunds policy</Link>).</p></> },
  { id: "transporters", title: "Transporters you add", body: <>
    <p>You can choose a transporter you know, even if they are not on TES yet. To do that, TES needs their <b>name and phone number</b>, and — if they are to be paid automatically — their <b>bank and account number</b>. Only add someone who knows you are adding them and agrees to be paid this way.</p>
    <p>TES sets up an account for them from that name and number so they can be assigned to orders and paid. The account can't be used to withdraw money until the person confirms it is theirs. We use these details only to arrange and pay for deliveries, and to let them take over their account. They can ask us to remove their details at any time; see the Privacy policy.</p>
    <p>The bank must confirm that the account is in the transporter's name before TES saves it, so a delivery fee can't be sent to someone else's account. Payment still depends on the buyer confirming they received the order.</p></> },
  { id: "inapp", title: "Communication and evidence", body: <>
    <p>Agreements, requests and problem reports must be made through TES messaging on the order. <b>Only messages, files and records inside TES are considered</b> by mediators, the community panel and support. Anything agreed outside TES is not taken into account, and TES cannot help you enforce it.</p></> },
  { id: "disputes", title: "Disputes", body: <>
    <p>Either side can open a dispute from the order. For a live provider-supported payment, the provider handles any hold while a dispute is open, subject to its terms. A mediator reviews the record and proposes or records an outcome; some cases are escalated to a community panel. You agree that the provider may carry out any supported payment action in line with the recorded outcome and its terms.</p></> },
  { id: "money", title: "Deposits and withdrawals", body: <>
    <p>Wallet deposits, virtual-account funding and withdrawals are currently unavailable. Do not send money to previously issued TES account numbers or transfer funds outside an order. Marketplace checkout is test-only and no real money is collected. Any future deposit or payout service will be announced with its applicable provider terms before activation.</p></> },
  { id: "suspension", title: "Suspension and closing accounts", body: <>
    <p>We may limit or close an account that breaks these terms, puts others at risk, or where the law requires it. Any payment associated with an open order remains subject to the payment provider's terms and the applicable order and dispute process. You can ask for your account to be closed at any time under Settings → Privacy; some records must be kept (see the <Link to="/privacy">Privacy policy</Link>).</p></> },
  { id: "liability", title: "Liability", body: <>
    <p>TES provides the service with reasonable care. To the extent the law allows, TES is not liable for losses caused by the other party's conduct, by the quality or legality of goods, by delays in banks, networks or providers, or by anything agreed outside TES. Nothing here limits liability that cannot be limited by law.</p></> },
  { id: "law", title: "Changes and governing law", body: <>
    <p>We may update these terms; if a change affects you materially we will tell you in the app before it applies. These terms are governed by {LEGAL.governingLaw}. Questions: use <Help />.</p></> },
];
export function TermsPage() {
  return <LegalDoc docTitle="Terms of use" title="Terms of use" summary={<>The rules for using TES: how orders, provider-managed payments, delivery and disputes work, and why important agreements and evidence must stay in the order record.</>} sections={TERMS} />;
}

/* ───────────────────────────── Privacy ───────────────────────────── */
const PRIVACY: Section[] = [
  { id: "who", title: "Who we are", body: <>
    <p>TES operates this service and decides how your personal data is used. You can reach us about your data through <Help />. This policy is written to meet Nigerian data protection law, including the Nigeria Data Protection Act 2023.</p></> },
  { id: "collect", title: "What we collect, and why", body: <>
    <p>We collect only what the service needs.</p>
    <div className="overflow-x-auto"><table className="min-w-[480px]"><thead><tr><th scope="col" className="text-left">Data</th><th scope="col" className="text-left">Why</th></tr></thead><tbody>
      <tr><td>Name, email, phone, country, account type</td><td>Create and run your account; contact you about orders and security</td></tr>
      <tr><td>Identity and business documents, verification results</td><td>Complete provider onboarding or identity checks where required; protect accounts and prevent fraud</td></tr>
      <tr><td>Bank and payout details, including limited account identifiers</td><td>Set up or verify a payout destination where a provider-supported payout is available</td></tr>
      <tr><td>Orders, messages, files, dispute evidence, handover and tracking records</td><td>Run the order, resolve disputes, keep the record that mediators rely on</td></tr>
      <tr><td>Addresses and delivery locations</td><td>Arrange pickup and delivery; show a transporter where to go</td></tr>
      <tr><td>Order payment status and transaction records</td><td>Record order activity, reconcile disputes and meet financial and legal duties; the payment provider handles funds</td></tr>
      <tr><td>Security logs (for example sign-in and request-rate records)</td><td>Protect accounts and the service from abuse</td></tr>
    </tbody></table></div>
    <p>We do not use advertising or analytics trackers on this site, and we do not sell your data.</p></> },
  { id: "bvn", title: "BVN and bank checks", body: <>
    <p>Where provider onboarding or verification is required, you may be asked to enter a BVN or NIN and bank details in the provider flow. In the current EscrowPay test setup, these details are sent directly to EscrowPay and are not stored by TES. Live payments and payouts are not enabled.</p></> },
  { id: "share", title: "Who sees your data", body: <>
    <p><b>Other users.</b> The people on an order with you see your display name, account type, country and verification status, and what you put on the order (messages, files, delivery details). They do not see your email address, phone number, documents or bank details.</p>
    <p><b>Service providers</b> who process data for us:</p>
    <ul>
      <li>Supabase — database, sign-in, file storage and server functions.</li>
      <li>Vercel — application hosting and delivery.</li>
      <li>EscrowPay — test checkout and provider-side participant and payout verification. Live payments and payouts are not enabled.</li>
      <li>Google Maps — address lookup when you search for an address; the address you enter is sent to Google Maps.</li>
      <li>Video-call, WhatsApp and Telegram providers — only if you use those features or connect those channels.</li>
      <li>An email provider — to send sign-up and password messages.</li>
    </ul>
    <p>We share data with the authorities when the law requires it.</p></> },
  { id: "basis", title: "Why we may use it", body: <>
    <p>To provide the service you asked for (contract); to meet legal duties such as financial record-keeping; to keep the service safe and prevent fraud (legitimate interest); and where you have given consent — for example when you consent to share identity or payout details with a payment provider for verification. You can withdraw consent where we rely on it; that does not affect what was already done.</p></> },
  { id: "rights", title: "Your rights", body: <>
    <ul>
      <li>See and get a copy of your data.</li>
      <li>Correct what is wrong (Settings → Profile).</li>
      <li>Ask us to delete your data, to restrict its use, or to stop using it for something you object to.</li>
      <li>Withdraw consent you have given.</li>
      <li>Complain to the Nigeria Data Protection Commission.</li>
    </ul>
    <p>Make a request under <b>Settings → Privacy</b> ("Request data export" or "Request account closure") or through <Help />. A person on the TES team reviews each request.</p></> },
  { id: "keep", title: "How long we keep data", body: <>
    <p>We keep data while your account is open and for as long as needed to resolve disputes and meet financial and legal duties. When you close your account we delete or anonymise what we no longer need. <b>Records we are required or entitled to keep</b> — orders, payments, ledger entries, dispute decisions and the audit trail — are kept, with your personal details minimised where possible.</p></> },
  { id: "safe", title: "Keeping it safe", body: <>
    <p>Connections are encrypted. Access is controlled by account permissions and order participation; files are stored privately and opened through short-lived links; staff access is restricted by role and logged; passwords are handled by our sign-in provider and are never visible to TES. No system is perfectly secure. If a breach affects you we will tell you and the authorities as the law requires.</p></> },
  { id: "abroad", title: "Data outside Nigeria", body: <>
    <p>Some of our providers store or process data in other countries. We choose providers that protect data to a standard comparable to Nigerian law and rely on their contractual safeguards.</p></> },
  { id: "children", title: "Children", body: <>
    <p>TES is not for anyone under {LEGAL.minimumAge}. If we learn that a child has an account, we will close it.</p></> },
  { id: "changes", title: "Changes", body: <>
    <p>If we change this policy in a way that matters to you, we will tell you in the app before it applies. The version and date are at the top of this page.</p></> },
];
export function PrivacyPage() {
  return <LegalDoc docTitle="Privacy policy" title="Privacy policy" summary={<>What TES collects, why, who sees it, how long we keep it, and how to ask for a copy or for deletion. We collect only what the service needs, we don't track you for advertising, and we don't sell data.</>} sections={PRIVACY} />;
}

/* ───────────────────────────── Cookies ───────────────────────────── */
const COOKIES: Section[] = [
  { id: "short", title: "The short version", body: <><p>TES uses only the storage it needs to work. It does not use advertising, analytics or social-media tracking cookies or pixels. Because everything stored is essential, there is nothing to switch off — and no banner asking for consent.</p></> },
  { id: "what", title: "What is stored on your device", body: <>
    <div className="overflow-x-auto"><table className="min-w-[480px]"><thead><tr><th scope="col" className="text-left">Item</th><th scope="col" className="text-left">Purpose</th><th scope="col" className="text-left">How long</th></tr></thead><tbody>
      <tr><td>Sign-in session (browser local storage)</td><td>Keeps you signed in</td><td>Until you sign out or it expires</td></tr>
      <tr><td>App files cache (service worker)</td><td>Lets the app load faster and show an offline page. It never stores your orders, messages, payments or documents</td><td>Until a new version replaces it</td></tr>
      <tr><td>"Got it" on the storage notice</td><td>Remembers you have seen the notice</td><td>Until you clear site data</td></tr>
    </tbody></table></div></> },
  { id: "third", title: "Third parties", body: <><p>Google Maps is contacted only when you search for an address. This site does not load Google Fonts. Other third-party services are described in the Privacy policy.</p></> },
  { id: "control", title: "Your control", body: <><p>You can clear site data in your browser at any time; you will be signed out. Blocking all storage means you cannot sign in. For how we handle personal data, see the <Link to="/privacy">Privacy policy</Link>.</p></> },
];
export function CookiesPage() {
  return <LegalDoc docTitle="Cookies & storage" title="Cookies and storage" summary={<>What TES stores in your browser, and what it does not. Short answer: only what's needed to keep you signed in and the app working.</>} sections={COOKIES} />;
}
