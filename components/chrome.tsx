import { logoutTo, setLocale } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Logo } from "@/components/logo";
import { brand } from "@/lib/brand";
import { getMessages, locales } from "@/lib/i18n";
import { errorMessages, successMessages } from "@/lib/messages";
import { getAccount, getLocale } from "@/lib/session";

export async function Header() {
  const [account, locale] = await Promise.all([getAccount(), getLocale()]);
  const messages = getMessages(locale);
  const links = [
    { href: "/offres", label: messages.nav.offers },
    { href: "/publier", label: messages.nav.publish },
    { href: account?.role === "candidate" ? "/candidat/candidatures" : "/candidat", label: messages.nav.candidate },
    { href: account?.role === "employer" ? "/recruteur/tableau" : "/recruteur", label: messages.nav.employer },
    { href: "/admin", label: messages.nav.moderation },
  ];
  return (
    <header className="site-header">
      <p className="demo-banner">Démonstration : offres fictives, aucun recrutement réel.</p>
      <div className="bar wrap">
        <a className="brand-link" href="/" aria-label={brand.name}>
          <Logo />
        </a>
        <nav className="nav" aria-label="Navigation principale">
          {links.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>
      </div>
    </header>
  );
}

export async function Footer() {
  const locale = await getLocale();
  const messages = getMessages(locale);
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div>
          <Logo />
          <p>{brand.tagline}</p>
        </div>
        <p>
          Projet porté par {brand.owner}, {brand.baseCity} ({brand.baseCountry}). {brand.region} : {brand.countries}.
        </p>
        <p>
          <a href="/mentions-legales">Mentions légales</a>
          {" · "}
          <a href="/conditions">Conditions</a>
          {" · "}
          <a href="/confidentialite">Confidentialité</a>
        </p>
        <form action={setLocale} className="lang">
          <CsrfField />
          <label htmlFor="langue">{messages.languages.soon}</label>
          <select id="langue" name="langue" defaultValue={locale}>
            {locales.map((item) => (
              <option key={item.code} value={item.code} disabled={item.code !== "fr"}>
                {item.label}
                {item.code !== "fr" ? " (bientôt)" : ""}
              </option>
            ))}
          </select>
        </form>
      </div>
    </footer>
  );
}

export function Notice({ ok, erreur }: { ok?: string; erreur?: string }) {
  if (ok && successMessages[ok]) {
    return (
      <p className="notice ok" role="status">
        {successMessages[ok]}
      </p>
    );
  }
  if (erreur && errorMessages[erreur]) {
    return (
      <p className="notice err" role="alert">
        {errorMessages[erreur]}
      </p>
    );
  }
  return null;
}

export function LogoutButton({ next = "/" }: { next?: string }) {
  return (
    <form action={logoutTo}>
      <CsrfField />
      <input type="hidden" name="next" value={next} />
      <button className="btn btn-ghost" type="submit">
        Me déconnecter
      </button>
    </form>
  );
}

export function CitySync() {
  const code = `
    (function () {
      function sync(form) {
        var pays = form.querySelector("[data-pays]");
        var ville = form.querySelector("[data-ville]");
        if (!pays || !ville) return;
        var selected = pays.value;
        ville.querySelectorAll("optgroup").forEach(function (group) {
          group.hidden = !!(selected && group.getAttribute("data-pays") !== selected);
        });
        var current = ville.options[ville.selectedIndex];
        if (current && current.parentElement && current.parentElement.hidden) ville.value = "";
      }
      function bind(form) {
        var pays = form.querySelector("[data-pays]");
        if (!pays) return;
        pays.addEventListener("change", function () { sync(form); });
        sync(form);
      }
      document.querySelectorAll("form[data-search]").forEach(bind);
    })();
  `;
  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}

export function Consent() {
  const code = `
    (function () {
      var box = document.getElementById("consent");
      var button = document.getElementById("consent-ok");
      if (!box || !button) return;
      if (document.cookie.indexOf("es_consent=1") === -1) box.hidden = false;
      button.addEventListener("click", function () {
        document.cookie = "es_consent=1; path=/; max-age=31536000; samesite=lax";
        box.hidden = true;
      });
    })();
  `;
  return (
    <>
      <div id="consent" className="consent" hidden>
        <p>Cookies techniques uniquement : session, sécurité du formulaire, et ce choix. Pas de publicité.</p>
        <button id="consent-ok" className="btn btn-sahel" type="button">
          Accepter
        </button>
      </div>
      <script dangerouslySetInnerHTML={{ __html: code }} />
    </>
  );
}
