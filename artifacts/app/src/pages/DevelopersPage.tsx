import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, KeyRound, Loader2, Trash2 } from "lucide-react";
import Header from "@/components/Header";
import Seo from "@/components/Seo";
import MobileNav from "@/components/MobileNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const API_BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/movies-api`;

type ApiKey = { id: string; name: string; key_prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null };

const sha256 = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))))
    .map((b) => b.toString(16).padStart(2, "0")).join("");

const newKey = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return "afm_" + Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
};

const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success("Copied"));

const DevelopersPage = () => {
  const { user, loading } = useAuth();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);

  const load = async () => {
    const { data } = await supabase.from("api_keys").select("id,name,key_prefix,created_at,last_used_at,revoked_at").order("created_at", { ascending: false });
    setKeys((data as ApiKey[]) ?? []);
  };
  useEffect(() => { if (user) load(); }, [user]);

  const create = async () => {
    if (!user || !name.trim()) return;
    setBusy(true);
    const key = newKey();
    const { error } = await supabase.from("api_keys").insert({ user_id: user.id, name: name.trim().slice(0, 60), key_prefix: key.slice(0, 12), key_hash: await sha256(key) });
    setBusy(false);
    if (error) return toast.error("Could not create key");
    setFresh(key); setName(""); load();
  };

  const revoke = async (id: string) => {
    const { error } = await supabase.from("api_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast.error("Could not revoke key");
    toast.success("Key revoked"); load();
  };

  const example = `curl -H "x-api-key: YOUR_KEY" "${API_BASE}/trending"`;

  return (
    <div className="min-h-screen bg-background pb-24 md:pb-10">
      <Seo title="Developers: Movies API | AfuChat Movies" description="Create an API key and add movie and TV data to your own app." path="/developers" />
      <Header />
      <main className="pt-28 md:pt-24">
        <div className="mx-auto w-full max-w-3xl px-4 space-y-5">
          <h1 className="text-xl md:text-2xl font-bold py-4">Movies API</h1>

          <section className="p-4 bg-card rounded-lg space-y-2">
            <h2 className="text-sm font-semibold">How to use it</h2>
            <p className="text-xs md:text-sm text-muted-foreground">Send your key in the <code>x-api-key</code> header (or as <code>?api_key=</code>) on every request. Each key can make 120 requests per minute.</p>
            <div className="flex items-start gap-2">
              <code className="flex-1 text-xs bg-background rounded p-2 break-all">{example}</code>
              <Button size="icon" variant="ghost" aria-label="Copy example" onClick={() => copy(example)}><Copy className="h-4 w-4" /></Button>
            </div>
            <p className="text-xs text-muted-foreground">Endpoints: /trending, /movies/popular, /movies/top_rated, /movies/upcoming, /movies/now_playing, /tv/popular, /tv/top_rated, /tv/on_the_air, /search?q=, /discover/movie, /discover/tv, /genres, /movie/ID, /tv/ID, /tv/ID/season/N.</p>
          </section>

          {loading ? null : !user ? (
            <section className="p-4 bg-card rounded-lg">
              <p className="text-sm mb-3">Sign in to create API keys.</p>
              <Button asChild><Link to="/auth">Sign in</Link></Button>
            </section>
          ) : (
            <>
              <section className="p-4 bg-card rounded-lg space-y-3">
                <h2 className="text-sm font-semibold">Create a key</h2>
                <div className="flex gap-2">
                  <Input placeholder="Key name, e.g. My app" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
                  <Button onClick={create} disabled={busy || !name.trim()} className="gap-2">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}Create
                  </Button>
                </div>
                {fresh && (
                  <div className="rounded border border-primary/50 p-3 space-y-2">
                    <p className="text-xs font-semibold">Copy your key now. You won't be able to see it again.</p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 text-xs break-all">{fresh}</code>
                      <Button size="icon" variant="ghost" aria-label="Copy key" onClick={() => copy(fresh)}><Copy className="h-4 w-4" /></Button>
                    </div>
                  </div>
                )}
              </section>

              <section className="p-4 bg-card rounded-lg space-y-2">
                <h2 className="text-sm font-semibold">Your keys</h2>
                {keys.length === 0 && <p className="text-xs text-muted-foreground">No keys yet.</p>}
                {keys.map((k) => (
                  <div key={k.id} className="flex items-center justify-between gap-2 border-t border-border pt-2 first:border-0 first:pt-0">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{k.name} {k.revoked_at && <span className="text-xs text-destructive">(revoked)</span>}</p>
                      <p className="text-xs text-muted-foreground">{k.key_prefix}… · created {new Date(k.created_at).toLocaleDateString()} · {k.last_used_at ? `last used ${new Date(k.last_used_at).toLocaleDateString()}` : "never used"}</p>
                    </div>
                    {!k.revoked_at && (
                      <Button size="sm" variant="outline" className="gap-1" onClick={() => revoke(k.id)}><Trash2 className="h-3.5 w-3.5" />Revoke</Button>
                    )}
                  </div>
                ))}
              </section>
            </>
          )}
        </div>
      </main>
      <MobileNav />
    </div>
  );
};

export default DevelopersPage;
