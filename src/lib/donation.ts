/** The trust's bank accounts, for the Donate page and the ID card. */
export const BANK_ACCOUNTS = [
  { bank: "State Bank of India (SBI)", short: "State Bank of India", account: "43899477876", ifsc: "SBIN0002501" },
  { bank: "J&K Bank Account", short: "J&K Bank", account: "0044010100001215", ifsc: "JAKA0DOOROO" },
];

// The same code as the donation QR picture on the Donate page, one hex number per row of squares:
// upi://pay?pa=Q911410049@ybl&pn=PhonePeMerchant&mc=0000&mode=02&purpose=00
// If the trust's UPI ID ever changes, replace both.
const QR_ROWS = [
  "1fdfd5247f", "105a8f7941", "174ac5645d", "175592105d", "174e4e165d", "1047520941",
  "1fd555557f", "001cce4400", "16e571d04b", "100ff0ec80", "0b7ea8f9d4", "1f34227cac",
  "0c56087f7d", "139332d477", "1349df100c", "0b25efd249", "0c567f8cac", "1504533a6b",
  "1f5af29e83", "1a980e2d58", "0a631498b2", "1eb697a3ae", "0edbd92914", "092db64865",
  "034ca70cfe", "0e0c55d3d1", "0dcdb7802a", "1797d0b548", "025a25a7fd", "0012a91f19",
  "1fd5289157", "1055a10510", "17438655f0", "175fa524f5", "17599f70fa", "1046d518d4",
  "1fdebbc8f7",
];
/** Rows of the donation QR code; true is a dark square. */
export const DONATION_QR = QR_ROWS.map((row) =>
  Array.from(parseInt(row, 16).toString(2).padStart(QR_ROWS.length, "0"), (bit) => bit === "1"),
);
