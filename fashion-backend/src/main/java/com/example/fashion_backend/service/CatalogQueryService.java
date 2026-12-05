package com.example.fashion_backend.service;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

/** Page product IDs before fetching variant collections. */
@Service
public class CatalogQueryService {
    private final JdbcTemplate db;
    private final NamedParameterJdbcTemplate searchDb;

    public CatalogQueryService(JdbcTemplate db) {
        this.db = db;
        this.searchDb = new NamedParameterJdbcTemplate(db);
    }
    public List<String> ids(Integer page,Integer size,String gender,String category,String type,boolean preview) {
        if ((page==null)!=(size==null) || (page!=null && (page<0 || size<1 || size>200)))
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,"Invalid page/size (max 200)");
        if (category!=null) category=CatalogSearchText.stripDiacritics(category);
        StringBuilder sql=new StringBuilder("select id from products where catalog_eligible and (published or ?)");
        List<Object> args=new ArrayList<>();args.add(preview);
        if(gender!=null && !gender.isBlank()) {
            String g=gender.toLowerCase(Locale.ROOT);
            String code=switch(g) {case "nam","male" -> "MALE";case "nữ","nu","female" -> "FEMALE";case "unisex" -> "UNISEX";default -> g.toUpperCase(Locale.ROOT);};
            sql.append(" and (coalesce(gender_code,case lower(gender) when 'nam' then 'MALE' when 'nữ' then 'FEMALE' else upper(gender) end)=? or coalesce(gender_code,upper(gender))='UNISEX')");args.add(code);
        }
        if(category!=null && !category.isBlank()) {sql.append(" and (lower(category_code)=lower(?) or lower(category_slug) like lower(?) or lower(category_name) like lower(?))");args.add(category);args.add("%"+category+"%");args.add("%"+category+"%");}
        if ("OUTERWEAR".equalsIgnoreCase(type)) sql.append(" and outfit_role='OUTERWEAR'");
        else if(type!=null && !type.isBlank()) {sql.append(" and (lower(type)=lower(?) or lower(category_slug) like lower(?))");args.add(type);args.add("%"+type+"%");}
        sql.append(" order by id");
        if(page!=null){sql.append(" limit ? offset ?");args.add(size);args.add((long)page*size);}
        return db.query(sql.toString(),(rs,n)->rs.getString(1),args.toArray());
    }

    List<String> searchIds(CatalogSearchCriteria criteria, List<String> rankedIds, boolean preview,
                           int offset, int limit) {
        if (rankedIds != null && rankedIds.isEmpty()) return List.of();

        var textFilter = new TextFilter(criteria);
        var sql = new StringBuilder("select id");
        if (textFilter.gender != null) sql.append(", gender_code");
        if (!textFilter.terms.isEmpty()) sql.append(", title");
        if (textFilter.category != null) sql.append(", category_code");
        sql.append(" from products where catalog_eligible");
        var parameters = new MapSqlParameterSource();
        if (rankedIds == null) {
            sql.append(" and (published or :preview)");
            parameters.addValue("preview", preview);
        } else {
            sql.append(" and published and purchasable and id in (:ids)");
            parameters.addValue("ids", rankedIds);
        }
        if (!criteria.types().isEmpty()) {
            sql.append(" and type in (:types)");
            parameters.addValue("types", criteria.types());
        }
        if (criteria.price() != null) {
            sql.append(switch (criteria.price()) {
                case "<200" -> " and coalesce(price, 0) < 200000";
                case "200-500" -> " and price between 200000 and 500000";
                case "500-800" -> " and price between 500000 and 800000";
                case "800-1000" -> " and price between 800000 and 1000000";
                case ">1000" -> " and price > 1000000";
                default -> throw new IllegalArgumentException("Khoảng giá không hợp lệ.");
            });
        }
        sql.append(" order by ");
        if (criteria.sort() != null) {
            sql.append("coalesce(price, 0) ").append("desc".equals(criteria.sort()) ? "desc, " : "asc, ");
        }
        sql.append(rankedIds == null ? "id" : "array_position(cast(array[ :ids ] as text[]), cast(id as text))");
        if (!textFilter.active()) {
            sql.append(" limit :limit offset :offset");
            parameters.addValue("limit", limit).addValue("offset", offset);
            return searchDb.queryForList(sql.toString(), parameters, String.class);
        }

        // A match before the requested offset still suppresses fallback for this search.
        return searchDb.query(sql.toString(), parameters, rows -> {
            List<String> primary = new ArrayList<>();
            List<String> fallback = new ArrayList<>();
            int primaryCount = 0;
            int fallbackCount = 0;
            while (primary.size() < limit && rows.next()) {
                if (!textFilter.matchesFilters(rows)) continue;
                String title = textFilter.terms.isEmpty() ? "" : CatalogSearchText.normalize(rows.getString("title"));
                if (textFilter.terms.isEmpty() || CatalogSearchText.matches(title, textFilter.terms)) {
                    if (primaryCount >= offset) primary.add(rows.getString("id"));
                    primaryCount++;
                } else if (primaryCount == 0 && fallback.size() < limit && title.contains(textFilter.keyword)) {
                    if (fallbackCount >= offset) fallback.add(rows.getString("id"));
                    fallbackCount++;
                }
            }
            return primaryCount > 0 ? primary : fallback;
        });
    }

    private static final class TextFilter {
        private final String gender;
        private final String category;
        private final String keyword;
        private final List<String> terms;

        TextFilter(CatalogSearchCriteria criteria) {
            gender = criteria.gender();
            category = criteria.category();
            keyword = CatalogSearchText.normalize(criteria.q()).strip();
            terms = CatalogSearchText.words(keyword);
        }

        boolean active() {
            return gender != null || category != null || !terms.isEmpty();
        }

        boolean matchesFilters(ResultSet row) throws SQLException {
            return (gender == null || gender.equals(row.getString("gender_code")))
                    && (category == null || category.equals(row.getString("category_code")));
        }
    }
}
