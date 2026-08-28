//+------------------------------------------------------------------+
//|                                          BacktestLabBridge.mq5    |
//|  Pushes OHLCV bars and trade history from MT5 to your            |
//|  Backtest Lab ingest endpoint (/api/ingest) over HTTPS.          |
//|                                                                   |
//|  SETUP (once):                                                    |
//|   1. Copy this file into MQL5/Experts/ via MetaEditor, compile.   |
//|   2. In MT5: Tools > Options > Expert Advisors >                  |
//|        "Allow WebRequest for listed URL" and add your app's       |
//|        origin, e.g.  https://your-app.vercel.app                  |
//|   3. Drag the EA onto a chart of the symbol you want to stream.   |
//|   4. Set InpEndpoint + InpToken in the EA inputs.                 |
//+------------------------------------------------------------------+
#property copyright "Backtest Lab"
#property version   "1.00"
#property strict

input string InpEndpoint   = "https://your-app.vercel.app/api/ingest"; // Ingest URL
input string InpToken      = "DEV-LOCAL";        // Must match server INGEST_TOKEN
input string InpSymbol     = "";                 // Override symbol name (blank = chart symbol)
input ENUM_TIMEFRAMES InpTimeframe = PERIOD_D1;  // Bar timeframe to send
input int    InpBars       = 1000;               // How many recent bars to send
input int    InpSendSecs   = 60;                 // Re-send interval (seconds)
input bool   InpSendTrades = true;               // Also send trade history

datetime g_lastSend = 0;

//+------------------------------------------------------------------+
string SymName() { return InpSymbol == "" ? _Symbol : InpSymbol; }

//+------------------------------------------------------------------+
//| Minimal JSON string escaper                                      |
//+------------------------------------------------------------------+
string J(string s)
{
   string o = "";
   for(int i = 0; i < StringLen(s); i++)
   {
      ushort c = StringGetCharacter(s, i);
      if(c == '"' || c == '\\') { o += "\\"; o += ShortToString(c); }
      else o += ShortToString(c);
   }
   return o;
}

//+------------------------------------------------------------------+
//| Build the bars array as JSON (times sent as epoch seconds)       |
//+------------------------------------------------------------------+
string BuildBars()
{
   MqlRates rates[];
   ArraySetAsSeries(rates, true);
   int n = CopyRates(SymName(), InpTimeframe, 0, InpBars, rates);
   if(n <= 0) return "[]";

   string arr = "[";
   for(int i = n - 1; i >= 0; i--) // oldest -> newest
   {
      arr += StringFormat(
         "{\"time\":%d,\"open\":%.5f,\"high\":%.5f,\"low\":%.5f,\"close\":%.5f,\"volume\":%d}",
         (long)rates[i].time, rates[i].open, rates[i].high,
         rates[i].low, rates[i].close, (long)rates[i].tick_volume);
      if(i > 0) arr += ",";
   }
   arr += "]";
   return arr;
}

//+------------------------------------------------------------------+
//| Build closed deals + open positions as a trades JSON array       |
//+------------------------------------------------------------------+
string BuildTrades()
{
   string sym = SymName();
   string arr = "[";
   bool first = true;

   // Closed history (last 90 days).
   HistorySelect(TimeCurrent() - 90 * 24 * 60 * 60, TimeCurrent());
   int deals = HistoryDealsTotal();
   for(int i = 0; i < deals; i++)
   {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket == 0) continue;
      if(HistoryDealGetString(ticket, DEAL_SYMBOL) != sym) continue;
      long entry = HistoryDealGetInteger(ticket, DEAL_ENTRY);
      if(entry != DEAL_ENTRY_OUT) continue; // only closing deals

      long   type   = HistoryDealGetInteger(ticket, DEAL_TYPE);
      double price  = HistoryDealGetDouble(ticket, DEAL_PRICE);
      double vol    = HistoryDealGetDouble(ticket, DEAL_VOLUME);
      double profit = HistoryDealGetDouble(ticket, DEAL_PROFIT);
      long   dtime  = (long)HistoryDealGetInteger(ticket, DEAL_TIME);
      // A closing SELL deal closes a long; a closing BUY closes a short.
      string side = (type == DEAL_TYPE_SELL) ? "long" : "short";

      if(!first) arr += ",";
      first = false;
      arr += StringFormat(
         "{\"ticket\":\"%I64u\",\"side\":\"%s\",\"volume\":%.2f,\"openPrice\":%.5f,\"closePrice\":%.5f,\"openTime\":%d,\"closeTime\":%d,\"profit\":%.2f}",
         ticket, side, vol, price, price, dtime, dtime, profit);
   }

   // Currently open positions.
   int positions = PositionsTotal();
   for(int i = 0; i < positions; i++)
   {
      ulong pticket = PositionGetTicket(i);
      if(!PositionSelectByTicket(pticket)) continue;
      if(PositionGetString(POSITION_SYMBOL) != sym) continue;

      long   ptype  = PositionGetInteger(POSITION_TYPE);
      double pvol   = PositionGetDouble(POSITION_VOLUME);
      double popen  = PositionGetDouble(POSITION_PRICE_OPEN);
      double pprof  = PositionGetDouble(POSITION_PROFIT);
      long   potime = (long)PositionGetInteger(POSITION_TIME);
      string pside  = (ptype == POSITION_TYPE_BUY) ? "long" : "short";

      if(!first) arr += ",";
      first = false;
      arr += StringFormat(
         "{\"ticket\":\"%I64u\",\"side\":\"%s\",\"volume\":%.2f,\"openPrice\":%.5f,\"closePrice\":null,\"openTime\":%d,\"closeTime\":null,\"profit\":%.2f}",
         pticket, pside, pvol, popen, potime, pprof);
   }

   arr += "]";
   return arr;
}

//+------------------------------------------------------------------+
//| POST a JSON body to the endpoint                                 |
//+------------------------------------------------------------------+
void Send()
{
   string body = "{\"symbol\":\"" + J(SymName()) + "\",\"bars\":" + BuildBars();
   if(InpSendTrades) body += ",\"trades\":" + BuildTrades();
   body += "}";

   char post[];
   char result[];
   string result_headers;
   StringToCharArray(body, post, 0, StringLen(body), CP_UTF8);
   // StringToCharArray appends a trailing 0; drop it so the body is valid JSON.
   int len = ArraySize(post);
   if(len > 0 && post[len - 1] == 0) ArrayResize(post, len - 1);

   string headers = "Content-Type: application/json\r\nX-Ingest-Token: " + InpToken + "\r\n";

   ResetLastError();
   int code = WebRequest("POST", InpEndpoint, headers, 5000, post, result, result_headers);

   if(code == -1)
   {
      int err = GetLastError();
      PrintFormat("[BacktestLab] WebRequest failed (err %d). Did you whitelist the URL in Tools > Options?", err);
      return;
   }
   string resp = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   PrintFormat("[BacktestLab] HTTP %d  %s", code, resp);
}

//+------------------------------------------------------------------+
int OnInit()
{
   PrintFormat("[BacktestLab] Bridge started for %s -> %s", SymName(), InpEndpoint);
   Send();               // push immediately on attach
   g_lastSend = TimeCurrent();
   EventSetTimer(1);
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTimer()
{
   if(TimeCurrent() - g_lastSend >= InpSendSecs)
   {
      Send();
      g_lastSend = TimeCurrent();
   }
}
//+------------------------------------------------------------------+
