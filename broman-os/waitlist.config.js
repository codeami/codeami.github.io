// @flow site/try-waitlist (waitlist)
// Early-access form target. The captain fills these in after creating the Google Form
// (steps: data/broman-waitlist/google-form-setup.md in the firstmate repo).
// While any value still holds PLACEHOLDER, the button reads "Opening soon" and nothing is sent.
window.BROMAN_WAITLIST = {
  action: 'https://docs.google.com/forms/d/e/PLACEHOLDER-GOOGLE-FORM-ID/formResponse', // PLACEHOLDER
  emailEntry: 'entry.PLACEHOLDER-EMAIL', // PLACEHOLDER
  useEntry: 'entry.PLACEHOLDER-USE', // PLACEHOLDER
  // The join page (broman-os/join/) also needs these three short-answer questions in the same Form.
  nameEntry: 'entry.PLACEHOLDER-NAME', // PLACEHOLDER
  stepEntry: 'entry.PLACEHOLDER-STEP', // PLACEHOLDER
  answersEntry: 'entry.PLACEHOLDER-ANSWERS', // PLACEHOLDER
};
