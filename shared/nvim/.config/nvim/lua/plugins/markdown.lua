-- Notes are prose, not a style-checked codebase: markdownlint is off everywhere
-- the lang.markdown extra wires it in (linter, format-on-save fixer, Mason).
-- The extra stays for markdown-preview.nvim (<leader>cp) and marksman.
local function drop_markdownlint(list)
  return vim.tbl_filter(function(name)
    return name ~= "markdownlint-cli2"
  end, list or {})
end

return {
  {
    "MeanderingProgrammer/render-markdown.nvim",
    ft = { "markdown" },
    dependencies = { "nvim-treesitter/nvim-treesitter", "nvim-tree/nvim-web-devicons" },
    opts = {
      file_types = { "markdown" },
      -- $…$ and $$…$$ math. Needs the treesitter `latex` parser (below) and a
      -- converter on PATH; latex2text comes from `uv tool install pylatexenc`.
      latex = { enabled = true, converter = { "utftex", "latex2text" } },
    },
    init = function()
      if vim.fn.executable("latex2text") == 0 and vim.fn.executable("utftex") == 0 then
        vim.schedule(function()
          vim.notify("render-markdown: no LaTeX converter; run `uv tool install pylatexenc`",
            vim.log.levels.WARN)
        end)
      end
    end,
  },
  -- The latex parser render-markdown needs. LazyVim merges ensure_installed
  -- (opts_extend), so this adds to its list instead of replacing it.
  -- latex is built from its grammar, which needs tree-sitter-cli
  -- (pacman -S tree-sitter-cli).
  {
    "nvim-treesitter/nvim-treesitter",
    opts = { ensure_installed = { "latex" } },
  },
  -- Image preview dropped: herdr's kitty-graphics passthrough could not be
  -- verified headlessly, and snacks.image would otherwise emit escapes silently.
  { "folke/snacks.nvim", opts = { image = { enabled = false } } },

  -- markdownlint off: linter, conform fixer, Mason install, none-ls source.
  {
    "mfussenegger/nvim-lint",
    optional = true,
    opts = function(_, opts)
      opts.linters_by_ft = opts.linters_by_ft or {}
      opts.linters_by_ft.markdown = drop_markdownlint(opts.linters_by_ft.markdown)
    end,
  },
  {
    "stevearc/conform.nvim",
    optional = true,
    opts = function(_, opts)
      for _, ft in ipairs({ "markdown", "markdown.mdx" }) do
        if opts.formatters_by_ft and opts.formatters_by_ft[ft] then
          opts.formatters_by_ft[ft] = drop_markdownlint(opts.formatters_by_ft[ft])
        end
      end
    end,
  },
  {
    "mason-org/mason.nvim",
    opts = function(_, opts)
      opts.ensure_installed = drop_markdownlint(opts.ensure_installed)
    end,
  },
  {
    "nvimtools/none-ls.nvim",
    optional = true,
    opts = function(_, opts)
      opts.sources = vim.tbl_filter(function(src)
        return src.name ~= "markdownlint_cli2"
      end, opts.sources or {})
    end,
  },
}
