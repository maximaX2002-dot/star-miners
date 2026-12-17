const SUPABASE_URL = "https://dzeufhlbrzyfsznzmmkv.supabase.co/";
const SUPABASE_KEY = "sb_publishable_Sf3NyAayCMxmptZotaAq6g_CEBg2HWk";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

async function testServer() {
  try {
    const url = SUPABASE_URL + "/functions/v1/telegram-auth";

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPABASE_KEY
      },
      body: "{}"
    });

    const result = await response.json();
    console.log("Ответ сервера:", result);
  } catch (error) {
    console.error("Ошибка сервера:", error);
  }
}

testServer();
