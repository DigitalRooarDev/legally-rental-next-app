/**
 * schema.org structured data, rendered into the server HTML.
 *
 * `<` is escaped so a listing name or description containing `</script>` can
 * neither end the tag early nor inject markup.
 *
 * @param {{data: object|object[]}} props
 */
export default function JsonLd({ data }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  );
}
