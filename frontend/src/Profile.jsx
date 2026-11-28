import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./Profile.css";

const MAP_START = [20.5937, 78.9629];
const GEO = "https://nominatim.openstreetmap.org";

export default function Profile({ API, authHeaders, onClose }) {
  const [profile, setProfile] = useState({
    name: "", email: "", phone: "", address: "", role: "", upiId: "", upiHolderName: "",
    profilePicture: "", location: null,
    businessDetails: { identificationType: "", identificationNumber: "" }
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [mapMessage, setMapMessage] = useState("Search for a place or click the map to select a location.");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState("");
  const mapNode = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const selectedRef = useRef(null);
  const apiBase = API.replace(/\/api\/?$/, "");

  const imageUrl = (src) => !src ? "" : src.startsWith("http") ? src : `${apiBase}${src}`;

  async function api(path, options = {}) {
    const res = await fetch(`${API}${path}`, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || "Request failed.");
    return data;
  }

  useEffect(() => {
    let live = true;
    api("/auth/profile", { headers: authHeaders() })
      .then((data) => {
        if (!live) return;
        const p = {
          ...profile, ...data,
          businessDetails: {
            identificationType: data.businessDetails?.identificationType || "",
            identificationNumber: data.businessDetails?.identificationNumber || ""
          }
        };
        setProfile(p);
        selectedRef.current = p.location || null;
        setSearchText(p.location?.formattedAddress || p.address || "");
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (loading || !mapNode.current || mapRef.current) return;
    const has = profile.location?.latitude != null && profile.location?.longitude != null;
    const center = has ? [Number(profile.location.latitude), Number(profile.location.longitude)] : MAP_START;
    const map = L.map(mapNode.current).setView(center, has ? 15 : 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'
    }).addTo(map);
    mapRef.current = map;
    if (has) setMarker(center[0], center[1], profile.location.formattedAddress || "");
    map.on("click", (e) => choosePoint(e.latlng.lat, e.latlng.lng));
    setTimeout(() => map.invalidateSize(), 180);
    return () => { map.remove(); mapRef.current = null; markerRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  function setMarker(lat, lon, label = "") {
    if (!mapRef.current) return;
    if (!markerRef.current) {
      markerRef.current = L.marker([lat, lon], { draggable: true }).addTo(mapRef.current);
      markerRef.current.on("dragend", () => {
        const p = markerRef.current.getLatLng();
        choosePoint(p.lat, p.lng, false);
      });
    } else markerRef.current.setLatLng([lat, lon]);
    markerRef.current.bindPopup(label || "Selected location").openPopup();
    selectedRef.current = { latitude: Number(lat), longitude: Number(lon), formattedAddress: label || "" };
    setProfile((old) => ({ ...old, location: selectedRef.current, ...(label ? { address: label } : {}) }));
  }

  async function reverseAddress(lat, lon) {
    const r = await fetch(`${GEO}/reverse?format=jsonv2&lat=${lat}&lon=${lon}`, {
      headers: { Accept: "application/json" }
    });
    if (!r.ok) throw new Error("Address lookup failed.");
    const d = await r.json();
    return d.display_name || "";
  }

  async function choosePoint(lat, lon, pan = true) {
    lat = Number(lat.toFixed(6)); lon = Number(lon.toFixed(6));
    setMarker(lat, lon, "Looking up address...");
    if (pan) mapRef.current?.panTo([lat, lon]);
    setMapMessage("Finding the address...");
    try {
      const address = await reverseAddress(lat, lon);
      setMarker(lat, lon, address);
      setSearchText(address);
      setMapMessage("Location selected. Drag the pin or click elsewhere to adjust it.");
    } catch {
      setMarker(lat, lon, "");
      setMapMessage("Coordinates selected. Address lookup failed; you can enter the address manually.");
    }
  }

  async function searchPlace(e) {
    e.preventDefault();
    if (!searchText.trim()) return;
    setSearching(true);
    setMapMessage("Searching for location...");
    try {
      const url = `${GEO}/search?format=jsonv2&limit=1&q=${encodeURIComponent(searchText.trim())}`;
      const r = await fetch(url, { headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error("Search service is temporarily unavailable.");
      const list = await r.json();
      if (!list.length) throw new Error("No matching place found. Try a nearby town or landmark.");
      const p = list[0], lat = Number(p.lat), lon = Number(p.lon);
      mapRef.current?.setView([lat, lon], 16);
      setMarker(lat, lon, p.display_name || searchText);
      setSearchText(p.display_name || searchText);
      setMapMessage("Place found. Drag the marker to fine-tune the position.");
    } catch (e2) { setMapMessage(e2.message); }
    finally { setSearching(false); }
  }

  function currentLocation() {
    if (!navigator.geolocation) {
      setMapMessage("Geolocation is not supported. Search or click the map instead.");
      return;
    }
    setMapMessage("Requesting location permission...");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        mapRef.current?.setView([p.coords.latitude, p.coords.longitude], 17);
        choosePoint(p.coords.latitude, p.coords.longitude, false);
      },
      (e) => setMapMessage(e.code === 1
        ? "Permission denied. You can still search or select a point manually."
        : "Could not get current location. Please select it on the map."),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }

  function field(e) { setProfile((p) => ({ ...p, [e.target.name]: e.target.value })); }
  function businessField(e) {
    setProfile((p) => ({ ...p, businessDetails: { ...p.businessDetails, [e.target.name]: e.target.value } }));
  }

  function choosePhoto(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) {
      setError("Select a JPG, PNG or WebP image."); e.target.value = ""; return;
    }
    if (f.size > 2 * 1024 * 1024) {
      setError("Profile picture must be 2 MB or smaller."); e.target.value = ""; return;
    }
    setError(""); setPhoto(f); setPreview(URL.createObjectURL(f));
  }

  async function uploadPhoto() {
    if (!photo) return;
    const body = new FormData();
    body.append("profilePicture", photo);
    const d = await api("/auth/profile/photo", { method: "POST", headers: authHeaders(), body });
    setProfile((p) => ({ ...p, profilePicture: d.profilePicture }));
    setPhoto(null); setPreview("");
  }

  async function removePhoto() {
    await api("/auth/profile/photo", { method: "DELETE", headers: authHeaders() });
    setProfile((p) => ({ ...p, profilePicture: "" }));
    setPhoto(null); setPreview("");
  }

  async function save(e) {
    e.preventDefault(); setSaving(true); setError(""); setSuccess("");
    try {
      const payload = {
        name: profile.name.trim(), phone: profile.phone.trim(), upiId: profile.upiId.trim(), upiHolderName: profile.upiHolderName.trim(),
        address: profile.address.trim(), location: selectedRef.current || profile.location || null,
        businessDetails: profile.role === "farmer" ? profile.businessDetails : {
          identificationType: "", identificationNumber: ""
        }
      };
      const d = await api("/auth/profile", {
        method: "PUT", headers: authHeaders(true), body: JSON.stringify(payload)
      });
      const updated = d.user || d;
      setProfile((p) => ({ ...p, ...updated }));
      const oldUser = JSON.parse(sessionStorage.getItem("user") || "{}");
      sessionStorage.setItem("user", JSON.stringify({ ...oldUser, ...updated }));
      if (photo) await uploadPhoto();
      setSuccess("Profile updated successfully.");
    } catch (e2) { setError(e2.message); }
    finally { setSaving(false); }
  }

  if (loading) return <div className="profile-overlay"><div className="profile-card profile-loading">Loading profile...</div></div>;

  return (
    <div className="profile-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="profile-card" role="dialog" aria-modal="true" aria-labelledby="profile-title">
        <header className="profile-heading">
          <div><p className="profile-eyebrow">ACCOUNT SETTINGS</p><h2 id="profile-title">My Profile</h2><p>Manage your details and saved location.</p></div>
          <button type="button" className="profile-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <form onSubmit={save}>
          <div className="profile-photo-row">
            <div className="profile-photo">
              {(preview || imageUrl(profile.profilePicture))
                ? <img src={preview || imageUrl(profile.profilePicture)} alt="Profile" />
                : <span>{profile.name?.charAt(0)?.toUpperCase() || "U"}</span>}
            </div>
            <div className="profile-photo-actions"><strong>Profile picture</strong><small>JPG, PNG or WebP · Max 2 MB</small>
              <label className="profile-secondary-button">Choose image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} hidden /></label>
              {(profile.profilePicture || preview) && <button type="button" className="profile-text-button" onClick={removePhoto}>Remove picture</button>}
            </div>
          </div>
          <div className="profile-form-grid">
            <label>Full name<input name="name" value={profile.name} onChange={field} required maxLength="100" /></label>
            <label>Email address<input value={profile.email} readOnly /></label>
            <label>Phone number<input name="phone" type="tel" value={profile.phone} onChange={field} required /></label>
            <label className="profile-full">Residential / delivery address<textarea name="address" rows="2" value={profile.address} onChange={field} required /></label>
          </div>
          <section className="profile-location-section">
            <div className="profile-section-title"><div><h3>📍 Select location on map</h3><p>Search, click the map, or drag the marker.</p></div>
              <button type="button" className="profile-secondary-button" onClick={currentLocation}>Use my current location</button>
            </div>
            <div className="profile-map-search">
              <input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search village, town, area or landmark..." aria-label="Search map" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchPlace(e); } }} />
              <button type="button" disabled={searching} onClick={searchPlace}>{searching ? "Searching..." : "Search"}</button>
            </div>
            <div ref={mapNode} className="profile-map" aria-label="Interactive map" />
            <p className="profile-map-message" aria-live="polite">{mapMessage}</p>
            {profile.location && <div className="profile-coordinates">
              <span>Latitude: {Number(profile.location.latitude).toFixed(6)}</span>
              <span>Longitude: {Number(profile.location.longitude).toFixed(6)}</span>
            </div>}
          </section>
          {profile.role === "farmer" && <section className="profile-business-section">
            <h3>UPI payment details</h3>
            <p>Enter the UPI ID and the name displayed on the receiving bank/UPI account. Customers will see these details before paying.</p>
            <label className="profile-full">UPI ID<input name="upiId" value={profile.upiId || ""} onChange={field} placeholder="yourname@okaxis" autoComplete="off" /></label>
            <label className="profile-full">UPI / Bank account holder name<input name="upiHolderName" value={profile.upiHolderName || ""} onChange={field} placeholder="Name as shown in your UPI app or bank account" autoComplete="name" /></label>
          </section>}
          {profile.role === "farmer" && <section className="profile-business-section">
            <h3>Optional business identification</h3>
            <p>Choose GSTIN or Aadhaar, not both. Avoid entering sensitive identification details unless genuinely required.</p>
            <label>Identification type<select value={profile.businessDetails.identificationType} onChange={(e) => setProfile((p) => ({
              ...p, businessDetails: { identificationType: e.target.value, identificationNumber: "" }
            }))}>
              <option value="">None</option><option value="GSTIN">GSTIN</option><option value="Aadhaar">Aadhaar</option>
            </select></label>
            {profile.businessDetails.identificationType && <label>Identification number
              <input name="identificationNumber" value={profile.businessDetails.identificationNumber}
                onChange={businessField} maxLength={profile.businessDetails.identificationType === "GSTIN" ? 15 : 12}
                placeholder={profile.businessDetails.identificationType === "GSTIN" ? "15-character GSTIN" : "12-digit Aadhaar"} autoComplete="off" />
            </label>}
          </section>}
          {error && <p className="profile-error" role="alert">{error}</p>}
          {success && <p className="profile-success" role="status">{success}</p>}
          <footer className="profile-footer"><button type="button" className="profile-cancel" onClick={onClose}>Cancel</button>
            <button type="submit" className="profile-save" disabled={saving}>{saving ? "Saving..." : "Save profile"}</button></footer>
        </form>
      </section>
    </div>
  );
}
