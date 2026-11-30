# frozen_string_literal: true

# Run in the local Canvas checkout with `rails runner`.
theme_url = ARGV.fetch(0)
script_url = ARGV.fetch(1)
unless theme_url.start_with?("https://localhost:3000/flamelink-canvas-theme.css?v=")
  abort "The theme URL must use local Canvas."
end
unless script_url.start_with?("https://localhost:3000/flamelink-canvas-theme.js?v=")
  abort "The script URL must use local Canvas."
end

account = Account.default
account.settings = account.settings.merge(global_includes: true)
account.save! if account.changed?

variables = {
  "ic-brand-global-nav-bgd" => "#02274c",
  "ic-brand-global-nav-logo-bgd" => "#02274c",
  "ic-brand-global-nav-ic-icon-svg-fill" => "#b9c7d8",
  "ic-brand-global-nav-ic-icon-svg-fill--active" => "#ffffff",
  "ic-brand-global-nav-menu-item__text-color" => "#ffffff",
  "ic-brand-global-nav-menu-item__text-color--active" => "#ffffff",
  "ic-brand-font-color-dark" => "#222222",
  "ic-link-color" => "#2773cb",
  "ic-brand-button--primary-bgd" => "#0059c0"
}

config = BrandConfig.for(variables: variables, css_overrides: theme_url, js_overrides: script_url)
config.save_unless_dup!
config.save_all_files!

if account.brand_config_md5 != config.md5
  previous_md5 = account.brand_config_md5
  account.update!(brand_config_md5: config.md5)
  BrandConfig.destroy_if_unused(previous_md5)
end

# Canvas keeps the effective theme in Redis. Clear a value cached before setup.
account.clear_downstream_caches(:brand_config)

puts "Canvas local theme ready: #{config.md5}"
