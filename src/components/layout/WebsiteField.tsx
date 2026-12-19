export default function WebsiteField() {
  return (
    <div className="website-field" aria-hidden="true">
      <label>
        请留空
        <input name="website" type="text" tabIndex={-1} autoComplete="off" />
      </label>
    </div>
  )
}
